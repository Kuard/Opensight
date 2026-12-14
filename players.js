// ── PLAYERS ────────────────────────────────────────────────────────────────────
// Player-roster management for Insight (Classic Mode + Spotlight share this).
//
// This file owns WHO the players are: creating a local player's display name,
// rendering the lobby roster, and adding/removing players from that roster.
//
// It does NOT own what players are doing in the game (subject selection,
// scoring, round progression, card state) - that remains in game.js, which
// still owns `room` (including `room.players`) as shared state, since the
// player list is stored alongside tightly-related round/game state
// (room.scores, room.subjectCounts, room.activeWriters, etc.) that a full
// split would risk destabilizing. See the "could not safely be separated"
// notes for why room.players itself stays put.
//
// This file depends on globals provided elsewhere, unchanged from before:
//   - `room`, `net`, `$`, `Sound`, `Vibrate`   (game.js / vibrations.js / networking.js)
//   - `broadcastToAll`, `disconnectPlayerConnection`   (networking.js)
// It must load after vibrations.js and networking.js, and before game.js
// (game.js's handleData() and lobby-sync branches call these functions).
// The game.js globals are read only when these function bodies run, after every
// script has loaded; they do not need to exist while this file is being parsed.

const LOBBY_MODE_DESCRIPTIONS = {
    classic: 'Answer a prompt, reveal the cards, and let the subject pick a favorite.',
    coin: 'Choose Coin Toss to risk a reveal on the flip, or Reputation to privately vote for who best fits each question.',
    casino: 'Play solo phone slots or join the shared Blackjack or Roulette table.',
    openbox: 'Write plausible answers or a True/False prompt, then make private predictions.',
    confessions: 'Answer the same question about another player anonymously; other players guess the writer and subject.'
};

const CLASSIC_CATEGORY_DEFINITIONS = [
    { value: 'Party', label: 'Party', description: 'Easygoing icebreakers and everyday questions for quick, funny answers.' },
    { value: 'Trouble', label: 'Trouble', description: 'Playfully mischievous scenarios and harmless trouble - teasing, not targeting.' },
    { value: 'Spicy', label: 'Spicy', description: 'Bolder, flirtier prompts. Keep it consensual, and feel free to pass.' },
    { value: 'Deep', label: 'Deep', description: 'Reflective prompts about feelings, values, and experiences; share only what feels okay.' },
    { value: 'Flirt', label: 'Flirt', description: 'Romantic and flirty questions; keep it comfortable and consensual for everyone.' },
    { value: 'Trash', label: 'Trash', description: 'Absurd, chaotic prompts built for silly, low-stakes answers.' },
    { value: 'NSFW (adults only)', label: 'NSFW (adults only)', description: 'Adult-only prompts; use only with consenting adults and respect everyone\'s boundaries.' },
    { value: 'Mixed', label: 'Mixed', description: 'A mixed selection from the available prompt styles.' }
];
const CLASSIC_CATEGORY_NAMES = Object.fromEntries(
    CLASSIC_CATEGORY_DEFINITIONS.map(({ value, label }) => [value, label])
);
const CLASSIC_CATEGORY_OPTIONS = CLASSIC_CATEGORY_DEFINITIONS.map(
    ({ value, label }) => [value, label]
);

const LOBBY_CATEGORY_DESCRIPTIONS = {
    classic: Object.fromEntries(
        CLASSIC_CATEGORY_DEFINITIONS.map(({ value, description }) => [value, description])
    ),
    coin: {
        Party: 'Light, playful scenarios to answer as the coin decides the outcome.',
        Spicy: 'Bolder, flirtier scenarios; keep it consensual and pass on anything uncomfortable.',
        Deep: 'Reflective scenarios; share only what you are comfortable putting into the round.'
    },
    casino: {
        slots: 'Solo phone slots: spin for a chance at matching-symbol payouts.',
        blackjack: 'Shared-table Blackjack: hit or stand, aiming for 21 without going over.',
        roulette: 'Shared European roulette: place private bets, watch the wheel, and win virtual credits.'
    },
    confessions: {
        classic: 'Friendly questions about another player\'s strengths, traits, and memorable details.',
        trouble: 'Playful what-ifs and harmless mischief about someone in the group.',
        deep: 'Thoughtful questions about trust and personal qualities; keep answers kind and comfortable.',
        trash: 'Silly, chaotic questions about another player - lighthearted, not mean-spirited.',
        nsfw: 'Adults-only (18+), suggestive dating and flirting prompts. Keep it non-explicit, consensual, and okay to pass.'
    },
    reputation: {
        classic: 'Everyday, positive superlatives; vote for the player who best fits.',
        trouble: 'Playful questions about harmless mischief and unlikely scenarios.',
        deep: 'Thoughtful questions about who is dependable, supportive, or insightful.',
        trash: 'Silly hypothetical superlatives and chaotic possibilities - just for fun.',
        nsfw: 'Adults-only (18+), suggestive dating and flirting prompts. Keep it non-explicit, consensual, and okay to pass.'
    },
    openbox: {
        classic: 'Light bluffing and prediction prompts with funny, everyday answers.',
        spicy: 'Bolder, playful prompts; keep it consensual and pass on anything uncomfortable.',
        deep: 'Reflective prompts for thoughtful answers and predictions; share only what feels okay.',
        nsfw: 'Adults-only prompts; use only with consenting adults and keep boundaries clear.'
    }
};

function getLobbyDescriptions(mode, category) {
    const resolvedMode = LOBBY_MODE_DESCRIPTIONS[mode] ? mode : 'classic';
    const reputationVariant = resolvedMode === 'coin' && CoinMode.isReputationVariant();
    const categoryMode = reputationVariant
        ? 'reputation'
        : resolvedMode;
    return {
        mode: reputationVariant
            ? 'Reputation type: everyone votes privately for the player who best fits each question.'
            : resolvedMode === 'coin'
                ? 'Coin Toss type: a hidden choice and target determine whether an answer is revealed.'
                : LOBBY_MODE_DESCRIPTIONS[resolvedMode],
        category: (LOBBY_CATEGORY_DESCRIPTIONS[categoryMode] || {})[category] || ''
    };
}

function getSocialCategoryLabel(category) {
    return category === 'nsfw' ? 'NSFW (18+)' : category[0].toUpperCase() + category.slice(1);
}

const LobbyDropdowns = (() => {
    function close(wrapper, restoreFocus) {
        const trigger = wrapper.querySelector('.lobby-select-trigger');
        const menu = wrapper.querySelector('.lobby-select-menu');
        menu.hidden = true;
        wrapper.classList.remove('is-open');
        trigger.setAttribute('aria-expanded', 'false');
        if (restoreFocus) trigger.focus();
    }

    function closeOthers(except) {
        document.querySelectorAll('.lobby-custom-select.is-open').forEach(wrapper => {
            if (wrapper !== except) close(wrapper, false);
        });
    }

    function refresh(select) {
        const wrapper = select.closest('.lobby-custom-select');
        if (!wrapper) return;
        const trigger = wrapper.querySelector('.lobby-select-trigger');
        const value = wrapper.querySelector('.lobby-select-value');
        const menu = wrapper.querySelector('.lobby-select-menu');
        const selected = Array.from(select.options).find(option => option.value === select.value);
        value.textContent = selected ? selected.textContent : '';
        menu.replaceChildren();
        Array.from(select.options).forEach(option => {
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'lobby-select-option';
            item.setAttribute('role', 'option');
            item.setAttribute('aria-selected', String(option === selected));
            item.tabIndex = -1;
            item.textContent = option.textContent;
            item.addEventListener('click', () => {
                select.value = option.value;
                refresh(select);
                close(wrapper, true);
                select.dispatchEvent(new Event('change', { bubbles: true }));
            });
            menu.appendChild(item);
        });
        trigger.disabled = select.disabled;
    }

    function open(wrapper, focusSelected) {
        closeOthers(wrapper);
        const select = wrapper.querySelector('select');
        const trigger = wrapper.querySelector('.lobby-select-trigger');
        const menu = wrapper.querySelector('.lobby-select-menu');
        refresh(select);
        menu.hidden = false;
        wrapper.classList.add('is-open');
        trigger.setAttribute('aria-expanded', 'true');
        if (focusSelected) {
            const selected = menu.querySelector('[aria-selected="true"]');
            (selected || menu.querySelector('[role="option"]'))?.focus();
        }
    }

    function initialize() {
        document.querySelectorAll('.lobby-custom-select').forEach(wrapper => {
            const trigger = wrapper.querySelector('.lobby-select-trigger');
            const menu = wrapper.querySelector('.lobby-select-menu');
            trigger.addEventListener('click', () => {
                if (menu.hidden) open(wrapper, false);
                else close(wrapper, false);
            });
            trigger.addEventListener('keydown', event => {
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault();
                    open(wrapper, true);
                } else if (event.key === 'Escape' && !menu.hidden) {
                    event.preventDefault();
                    close(wrapper, false);
                } else if (event.key === 'Tab' && !menu.hidden) {
                    close(wrapper, false);
                }
            });
            menu.addEventListener('keydown', event => {
                const options = Array.from(menu.querySelectorAll('[role="option"]'));
                const index = options.indexOf(document.activeElement);
                let nextIndex = index;
                if (event.key === 'ArrowDown') nextIndex = (index + 1 + options.length) % options.length;
                else if (event.key === 'ArrowUp') nextIndex = (index - 1 + options.length) % options.length;
                else if (event.key === 'Home') nextIndex = 0;
                else if (event.key === 'End') nextIndex = options.length - 1;
                else if (event.key === 'Escape') {
                    event.preventDefault();
                    close(wrapper, true);
                    return;
                } else if (event.key === 'Tab') {
                    close(wrapper, false);
                    return;
                } else {
                    return;
                }
                event.preventDefault();
                if (options[nextIndex]) options[nextIndex].focus();
            });
            refresh(wrapper.querySelector('select'));
        });
        document.addEventListener('click', event => {
            document.querySelectorAll('.lobby-custom-select.is-open').forEach(wrapper => {
                if (!wrapper.contains(event.target)) close(wrapper, false);
            });
        });
    }

    return { initialize, refresh };
})();

LobbyDropdowns.initialize();

// ── LOCAL PLAYER IDENTITY ────────────────────────────────────────────────────
function getCleanName() {
    let n = $('menuNameInput').value.trim();
    return n || "Player_" + Math.floor(Math.random() * 900);
}

function updateLobbySummary() {
    const modeLabel = $('lobbyModeSummary');
    const categoryLabel = $('lobbyCategorySummary');
    const metaLabel = $('lobbyMetaLabel');
    const categoryNames = {
        classic: CLASSIC_CATEGORY_NAMES,
        confessions: { classic: 'Classic', trouble: 'Trouble', deep: 'Deep', trash: 'Trash', nsfw: 'NSFW (18+)' },
        coin: room.coinModeConfig.type === 'reputation'
            ? Object.fromEntries(CoinMode.getReputationCategories()
                .map(category => [category, getSocialCategoryLabel(category)]))
            : { Party: 'Party', Spicy: 'Spicy', Deep: 'Deep' },
        casino: { slots: 'Slot Machine', blackjack: 'Blackjack', roulette: 'Roulette' },
        openbox: { classic: 'Classic', spicy: 'Spicy', deep: 'Deep', nsfw: 'NSFW (18+)' }
    };
    const modeNames = {
        classic: 'Classic', coin: 'Spotlight', casino: 'Casino', openbox: 'Openbox',
        confessions: 'Confessions'
    };
    const currentCategory = room.gameMode === 'coin'
        ? room.coinModeConfig.type === 'reputation' ? room.currentCategory : room.coinCategory
        : room.gameMode === 'casino' ? room.casinoCategory : room.currentCategory;
    const categories = categoryNames[room.gameMode] || categoryNames.classic;
    const categoryLabelText = categories[currentCategory] || currentCategory || 'Party';
    const descriptions = getLobbyDescriptions(room.gameMode, currentCategory);

    if (modeLabel) modeLabel.innerText = modeNames[room.gameMode] || 'Classic';
    if (categoryLabel) categoryLabel.innerText = categoryLabelText;
    const modeSummaryDescription = $('lobbyModeSummaryDescription');
    const categorySummaryDescription = $('lobbyCategorySummaryDescription');
    if (modeSummaryDescription) modeSummaryDescription.textContent = descriptions.mode;
    if (categorySummaryDescription) categorySummaryDescription.textContent = descriptions.category;
    const modeDescription = $('lobbyModeDescription');
    const categoryDescription = $('lobbyCategoryDescription');
    if (modeDescription) modeDescription.textContent = descriptions.mode;
    if (categoryDescription) categoryDescription.textContent = descriptions.category;
    if (metaLabel) {
        const count = Array.isArray(room.players) ? room.players.length : 0;
        const maxRounds = room.maxRounds;
        const rounds = maxRounds === 'unlimited' ? 'Unlimited' : `${maxRounds || 10}`;
        metaLabel.innerText = `${count} / 10 players${room.gameMode === 'casino' ? ' · Casino' : ` · ${rounds} rounds`}`;
        const minimumPlayers = room.gameMode === 'casino'
            ? ['slots', 'roulette'].includes(room.casinoCategory) ? 1 : 2
            : room.gameMode === 'openbox' ||
                (room.gameMode === 'coin' && room.coinModeConfig.type === 'reputation')
                ? 2
                : 3;
        metaLabel.className = count >= minimumPlayers
            ? 'lobby-meta ready'
            : 'lobby-meta';
    }

    refreshLobbySettingsControls();
}

function refreshLobbySettingsControls() {
    const modeSelect = $('lobbyModeSelect');
    const categorySelect = $('lobbyCategorySelect');
    const writeTime = $('classicWriteSeconds');
    const voteTime = $('classicVoteSeconds');
    const rouletteRepaymentControls = $('rouletteRepaymentControls');
    const rouletteRepaymentToggle = $('rouletteRepaymentToggle');
    if (modeSelect) {
        modeSelect.value = room.gameMode || 'classic';
        LobbyDropdowns.refresh(modeSelect);
    }
    if (writeTime) writeTime.value = String(room.timeLimit);
    if (voteTime) voteTime.value = String(room.voteTimeLimit);
    if (typeof updateClassicTimerPreview === 'function') updateClassicTimerPreview();
    if (categorySelect) {
        const categorySets = {
            classic: CLASSIC_CATEGORY_OPTIONS,
            confessions: SocialModes.getCategories('confessions').map(category => [category, getSocialCategoryLabel(category)]),
            coin: room.coinModeConfig.type === 'reputation'
                ? CoinMode.getReputationCategories()
                    .map(category => [category, getSocialCategoryLabel(category)])
                : [['Party', 'Party'], ['Spicy', 'Spicy'], ['Deep', 'Deep']],
            casino: [['slots', 'Slot Machine'], ['blackjack', 'Blackjack'], ['roulette', 'Roulette']],
            openbox: [['classic', 'Classic'], ['spicy', 'Spicy'], ['deep', 'Deep'], ['nsfw', 'NSFW (18+)']]
        };
        const selected = room.gameMode === 'coin'
            ? room.coinModeConfig.type === 'reputation' ? room.currentCategory : room.coinCategory
            : room.gameMode === 'casino' ? room.casinoCategory : room.currentCategory;
        const options = categorySets[room.gameMode] && categorySets[room.gameMode].length
            ? categorySets[room.gameMode]
            : room.gameMode === 'confessions'
                ? [['classic', 'Classic']]
                : categorySets.classic;
        categorySelect.replaceChildren();
        options.forEach(([value, label]) => {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = label;
            categorySelect.appendChild(option);
        });
        categorySelect.value = options.some(([value]) => value === selected) ? selected : options[0][0];
        LobbyDropdowns.refresh(categorySelect);
    }
    if (rouletteRepaymentControls) {
        rouletteRepaymentControls.hidden = room.gameMode !== 'casino' ||
            room.casinoCategory !== 'roulette';
    }
    if (rouletteRepaymentToggle) {
        rouletteRepaymentToggle.checked = room.rouletteRepaymentEnabled === true;
        rouletteRepaymentToggle.disabled = net.role !== 'host' || room.phase !== 'lobby';
    }
    if (typeof Openbox !== 'undefined') Openbox.refreshLobbyControls();
    if (typeof CoinMode !== 'undefined') CoinMode.refreshLobbyControls();
}

// ── LOBBY ROSTER UI ───────────────────────────────────────────────────────────
// Renders the current room.players list into the lobby grid, including the
// host's kick affordance and the "need N more players" / Start Game readiness
// state. Called both locally (after addTestBots/kickPlayer) and from game.js's
// handleData() after a SYNC_LOBBY / JOIN broadcast updates room.players.
function updateLobbyUI() {
    const grid = $('lobbyPlayerGrid');
    grid.innerHTML = "";
    const hostIndex = net.role === 'host' ? room.players.indexOf(net.myName) : 0;
    const resolvedHostIndex = hostIndex >= 0 ? hostIndex : 0;
    let guestNumber = 0;
    room.players.forEach((p, index) => {
        const pill = document.createElement('div');
        const isHost = index === resolvedHostIndex;
        pill.className = isHost ? "player-pill player-host" : "player-pill";
        if (!isHost) {
            const numberSpan = document.createElement('span');
            numberSpan.className = 'player-number';
            numberSpan.innerText = String(++guestNumber);
            pill.appendChild(numberSpan);
        }
        const nameSpan = document.createElement('span');
        nameSpan.className = 'player-name';
        nameSpan.innerText = p;
        pill.appendChild(nameSpan);
        if (net.role === 'host' && p !== net.myName) {
            const kick = document.createElement('span');
            kick.className = "kick-btn";
            kick.innerHTML = "&times;";
            kick.onclick = () => kickPlayer(p);
            pill.appendChild(kick);
        }
        grid.appendChild(pill);
    });

    const count  = room.players.length;
    const minimumPlayers = room.gameMode === 'casino'
        ? ['slots', 'roulette'].includes(room.casinoCategory) ? 1 : 2
        : room.gameMode === 'openbox' ||
            (room.gameMode === 'coin' && room.coinModeConfig.type === 'reputation')
            ? 2
            : 3;
    const needed = Math.max(0, minimumPlayers - count);
    const hostControls = $('hostOnlyControls');
    const readOnlySettings = $('lobbyReadOnlySettings');
    if (hostControls) hostControls.style.display = net.role === 'host' ? 'block' : 'none';
    if (readOnlySettings) readOnlySettings.hidden = net.role === 'host';
    updateLobbySummary();

    const startBtn = $('hostStartBtn');
    if (startBtn) {
        startBtn.disabled = count < minimumPlayers;
        startBtn.innerText = count < minimumPlayers
            ? `Need ${needed} more player${needed > 1 ? 's' : ''}...`
            : room.gameMode === 'casino' ? `Open ${
                room.casinoCategory === 'blackjack' ? 'Blackjack'
                    : room.casinoCategory === 'roulette' ? 'Roulette' : 'Slots'
            }`
                : 'Start Game';
    }
    const botButton = $('botAddBtn');
    const hasBots = room.players.some(player => typeof Bots !== 'undefined' && Bots.isBot(player));
    if (botButton) {
        botButton.style.display = net.role === 'host' ? 'block' : 'none';
        botButton.disabled = hasBots || room.players.length >= 10;
        botButton.textContent = hasBots ? 'Room bots are ready in every mode' : 'Add test players';
    }
    if (typeof Blackjack !== 'undefined') {
        Blackjack.syncRoomBots();
        Blackjack.render();
    }
}

// ── ROSTER MUTATION ───────────────────────────────────────────────────────────
// kickPlayer removes a player from the roster (host only, via the kick button
// above). The actual connection teardown is a networking concern and stays in
// networking.js's disconnectPlayerConnection() - this only updates room.players
// and re-broadcasts/re-renders, matching the original behavior exactly.
function kickPlayer(name) {
    disconnectPlayerConnection(name);
    if (typeof Roulette !== 'undefined') Roulette.onPlayerLeft(name);
    room.players = room.players.filter(p => p !== name);
    if (typeof Openbox !== 'undefined') Openbox.onPlayerLeft(name);
    if (typeof Blackjack !== 'undefined') Blackjack.onPlayerLeft(name);
    broadcastToAll({ type: 'SYNC_LOBBY', players: room.players, category: room.currentCategory, gameMode: room.gameMode, coinCategory: room.coinCategory, coinModeConfig: room.coinModeConfig, casinoCategory: room.casinoCategory, rouletteRepaymentEnabled: room.rouletteRepaymentEnabled, gamblingEnabled: room.gamblingEnabled, playedQuestions: room.playedQuestions, openboxConfig: room.openboxConfig, timeLimit: room.timeLimit, voteTimeLimit: room.voteTimeLimit });
    updateLobbyUI();
    Vibrate.click();
}

// addTestBots adds fake players to the roster for local testing. Kept here
// since its sole responsibility is roster mutation (adding names to
// room.players) plus the same broadcast/UI-refresh pattern as kickPlayer.
function addTestBots() {
    if (net.role !== 'host') return;
    const availableSeats = Math.max(0, 10 - room.players.length);
    const candidates = ['bot1', 'bot2', 'bot3'].filter(bot => !room.players.includes(bot));
    candidates.slice(0, availableSeats).forEach(bot => room.players.push(bot));
    if (!candidates.length) {
        if (typeof showToast === 'function') showToast('Room bots are already in the lobby.');
        return;
    }
    if (availableSeats === 0) {
        if (typeof showToast === 'function') showToast('The room is full; remove a player before adding bots.');
        return;
    }
    broadcastToAll({ type: 'SYNC_LOBBY', players: room.players, category: room.currentCategory, gameMode: room.gameMode, coinCategory: room.coinCategory, coinModeConfig: room.coinModeConfig, casinoCategory: room.casinoCategory, rouletteRepaymentEnabled: room.rouletteRepaymentEnabled, gamblingEnabled: room.gamblingEnabled, playedQuestions: room.playedQuestions, openboxConfig: room.openboxConfig, timeLimit: room.timeLimit, voteTimeLimit: room.voteTimeLimit });
    updateLobbyUI();
    Sound.play(500, 'sine', 0.1);
    Vibrate.tap();
}