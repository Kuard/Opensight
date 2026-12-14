// ── UTILITIES ──────────────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);

// ── QUESTION POOLS (Loaded dynamically) ─────────────────────────────────────────
let QUESTIONS = {};

fetch('questions.json?v=classic-category-alignment1')
    .then(response => {
        if (!response.ok) throw new Error("Network response was not ok");
        return response.json();
    })
    .then(data => {
        QUESTIONS = data;
        QUESTIONS.Mixed = [];
        for (const cat in QUESTIONS) {
            if (cat !== 'Mixed' && Array.isArray(QUESTIONS[cat])) {
                QUESTIONS.Mixed.push(...QUESTIONS[cat]);
            }
        }
        console.log("Questions loaded successfully!");
        if (typeof updateLobbyUI === 'function') updateLobbyUI();
    })
    .catch(err => {
        console.error("Error loading questions.json:", err);
    });

fetch('social_questions.json?v=20261201-social-nsfw1')
    .then(response => {
        if (!response.ok) throw new Error(`Network response was not ok (${response.status})`);
        return response.json();
    })
    .then(data => {
        SocialModes.setQuestions(data.confessions);
        CoinMode.setReputationQuestions(data.reputation);
    })
    .catch(err => {
        console.error("Error loading social_questions.json:", err);
    });

// ── STATE ──────────────────────────────────────────────────────────────────────
let room = {
    id:'', players:[], currentSubject:'', currentPrompt:'', currentCategory:'Party',
    gameMode: 'classic',
    coinCategory: 'Party',
    coinModeConfig: {
        type: 'coinToss', reputationCategory: 'classic'
    },
    casinoCategory: 'slots',
    rouletteRepaymentEnabled: false,
    openboxConfig: {
        type: 'openAnswer', category: 'classic', submitSeconds: 60, voteSeconds: 45
    },
    gamblingEnabled: true,
    cards:[], timeLimit:45, voteTimeLimit:30, playedQuestions:[],
    scores: {},          
    subjectCounts: {},    
    lateJoiners: [],      
    maxRounds: 10,        
    roundCount: 0,        
    roundActive: false,   
    activeWriters: [],
    phase: 'lobby',
    communityVotes: {},
    communityWinners: [],
    voteEligible: [],
    writerTimes: {},
    gamblingDeadlines: {},
    writersReady: [],
    gamblingDone: []
};
let roundTimerInterval = null;
let communityVoteTimeout = null;
let screenTransitionChangeTime = 0; 
const TIMEOUT_MESSAGES = [
    "Ran out of time!",
    "Time's up! The answer escaped through a side door.",
    "The clock won; your card has turned into a pumpkin.",
    "Your time vanished faster than snacks at game night.",
    "Deadline bonked you; the pen has entered witness protection."
];
let timeoutMessageBag = [];
let lastTimeoutMessage = null;

function getRandomTimeoutMessage() {
    if (timeoutMessageBag.length === 0) {
        timeoutMessageBag = TIMEOUT_MESSAGES.slice();
        for (let index = timeoutMessageBag.length - 1; index > 0; index--) {
            const swapIndex = Math.floor(Math.random() * (index + 1));
            [timeoutMessageBag[index], timeoutMessageBag[swapIndex]] =
                [timeoutMessageBag[swapIndex], timeoutMessageBag[index]];
        }
        if (timeoutMessageBag.length > 1 &&
            timeoutMessageBag[timeoutMessageBag.length - 1] === lastTimeoutMessage) {
            [timeoutMessageBag[0], timeoutMessageBag[timeoutMessageBag.length - 1]] =
                [timeoutMessageBag[timeoutMessageBag.length - 1], timeoutMessageBag[0]];
        }
    }

    lastTimeoutMessage = timeoutMessageBag.pop();
    return lastTimeoutMessage;
}

function selectFairSubject(players, counts, previousSubject) {
    const candidates = [...new Set((players || []).filter(player => typeof player === 'string' && player))];
    if (candidates.length === 0) return null;

    const subjectCounts = counts || {};
    let minimum = Infinity;
    candidates.forEach(player => {
        const count = Number.isFinite(subjectCounts[player]) ? subjectCounts[player] : 0;
        minimum = Math.min(minimum, count);
    });

    const fairestPool = candidates.filter(player =>
        (Number.isFinite(subjectCounts[player]) ? subjectCounts[player] : 0) === minimum
    );
    const nonRepeatingPool = fairestPool.filter(player => player !== previousSubject);
    const selectionPool = nonRepeatingPool.length > 0 ? nonRepeatingPool : fairestPool;
    const subject = selectionPool[Math.floor(Math.random() * selectionPool.length)];
    subjectCounts[subject] = (subjectCounts[subject] || 0) + 1;
    return subject;
}

// ── MULTI-SUBJECT PROMPTS (classic mode) ─────────────────────────────────────
// [Subject]  = the MAIN subject: holds the phone, sees the prompt, does NOT write.
// [Subject2] / [Subject3] = extra named players (3 names max in one prompt).
// They only make the prompt more questionable - they still write cards like
// every other writer. A prompt that needs N names needs at least N players.
function getPromptSubjectSlots(rawQuestion) {
    let slots = 1;
    const pattern = /\[Subject([23])\]/g;
    let match;
    while ((match = pattern.exec(String(rawQuestion))) !== null) {
        slots = Math.max(slots, Number(match[1]));
    }
    return slots;
}

function pickExtraSubjects(players, mainSubject, count) {
    const pool = [...new Set((players || []).filter(player =>
        typeof player === 'string' && player && player !== mainSubject))];
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, Math.max(0, count));
}

function buildSubjectPrompt(rawQuestion, mainSubject, extraSubjects) {
    return String(rawQuestion)
        .replace(/\[Subject([23])\]/g, (token, n) => (extraSubjects || [])[Number(n) - 2] || mainSubject)
        .replace(/\[Subject\]/g, mainSubject);
}

// ── MOBILE ADDRESS BAR HIDING ────────────────────────────────────────────────
window.addEventListener('load', () => {
    window.scrollTo(0, 1);
    setTimeout(() => window.scrollTo(0, 1), 100);
    setTimeout(() => window.scrollTo(0, 1), 500);
});

// ── LOBBY DEFAULTS SYNC ───────────────────────────────────────────────────────
function closeLobbySettings() {
    const settings = document.getElementById('lobbySettingsDetails');
    if (settings) settings.open = false;
}

function resetLobbyDefaultsUI() {
    closeLobbySettings();
    room.coinCategory = 'Party';
    room.coinModeConfig = CoinMode.normalizeConfig({
        ...room.coinModeConfig,
        type: 'coinToss',
        reputationCategory: 'classic'
    });
    room.casinoCategory = 'slots';
    room.rouletteRepaymentEnabled = false;
    room.openboxConfig = Openbox.normalizeConfig({
        ...Openbox.DEFAULT_CONFIG,
        category: 'classic'
    });
    document.querySelectorAll('.deck-pill').forEach(p => p.classList.remove('active'));
    const classicPill = $('deckPillClassic');
    if (classicPill) classicPill.classList.add('active');

    room.maxRounds = 10;
    syncRoundLimitSelection();

    if (typeof CoinMode !== 'undefined' && CoinMode.setGameMode) {
        CoinMode.setGameMode('classic');
    }
    if (typeof updateLobbySummary === 'function') updateLobbySummary();
}

// ── HELPERS ────────────────────────────────────────────────────────────────────
let screenTransitionElement = null;
let screenTransitionHandler = null;

function clearScreenTransitions() {
    if (screenTransitionElement && screenTransitionHandler) {
        screenTransitionElement.removeEventListener('animationend', screenTransitionHandler);
        screenTransitionElement.removeEventListener('animationcancel', screenTransitionHandler);
    }
    screenTransitionElement = null;
    screenTransitionHandler = null;
    document.querySelectorAll('.screen.notebook-transition-outgoing').forEach(screen => {
        screen.classList.remove('active');
    });
    document.querySelectorAll('.screen').forEach(screen => {
        screen.classList.remove(
            'notebook-transition-outgoing',
            'notebook-transition-incoming',
            'notebook-camera-zoom-in',
            'notebook-camera-zoom-out',
            'notebook-camera-reveal',
            'page-turn-enter'
        );
    });
}

function watchScreenTransition(element) {
    if (!element) return;
    const finish = event => {
        if (event.target !== element) return;
        clearScreenTransitions();
    };
    screenTransitionElement = element;
    screenTransitionHandler = finish;
    element.addEventListener('animationend', finish);
    element.addEventListener('animationcancel', finish);
}

function showScreen(id) {
    if (id === 'scrLobby') closeLobbySettings();
    const previousScreen = document.querySelector('.screen.notebook-transition-incoming.active')
        || document.querySelector('.screen.active');
    const shouldTurnPage = previousScreen && previousScreen.id !== id;
    clearScreenTransitions();
    const isNotebookScreen = screen => screen && ['scrMenu', 'scrJoin', 'scrLobby'].includes(screen.id);
    const isGamePageScreen = screen => screen && [
        'scrGambling', 'scrWriterInput', 'scrRevealStage', 'scrSubjectLounge',
        'scrCoinPhase1', 'scrCoinPhase2', 'scrCoinStage', 'scrCoinReputation',
        'scrOpenbox', 'scrSocialMode', 'scrRoulette'
    ].includes(screen.id);
    const zoomingIntoLobby = shouldTurnPage && id === 'scrLobby' &&
        ['scrMenu', 'scrJoin'].includes(previousScreen.id);
    const zoomingOutToNotebook = shouldTurnPage &&
        isGamePageScreen(previousScreen) && isNotebookScreen($(id));
    if (isGamePageScreen(previousScreen)) previousScreen.classList.add('notebook-game-page');
    if (isGamePageScreen($(id))) $(id).classList.add('notebook-game-page');
    const notebookTransition = shouldTurnPage && (
        (isNotebookScreen(previousScreen) && isNotebookScreen($(id)))
        || isGamePageScreen(previousScreen)
        || isGamePageScreen($(id))
    );
    if (notebookTransition && isNotebookScreen(previousScreen) && isNotebookScreen($(id))) {
        Sound.playEffect('pageFlip');
    }
    const isCoverScene = id === 'scrMenu' || id === 'scrJoin';
    const menuActions = document.querySelectorAll(
        '#scrMenu .notebook-choice, #scrMenu .cover-leave-button'
    );
    const joinActions = document.querySelectorAll('#scrJoin .notebook-choice');
    if (id === 'scrLobby') {
        [...menuActions, ...joinActions].forEach(action => { action.hidden = true; });
    } else if (id === 'scrMenu') {
        menuActions.forEach(action => { action.hidden = false; });
    } else if (id === 'scrJoin') {
        joinActions.forEach(action => { action.hidden = false; });
    }
    const app = document.querySelector('.app-container');
    document.body.classList.toggle('cover-scene', isCoverScene);
    document.body.classList.toggle('notebook-scene', id === 'scrLobby');
    document.body.classList.toggle('notebook-game-scene', isGamePageScreen($(id)));
    app.classList.toggle('cover-scene', isCoverScene);
    app.classList.toggle('notebook-scene', id === 'scrLobby');
    app.classList.toggle('openbox-active', id === 'scrOpenbox');

    if (id === 'scrMenu') {
        const notebook = $('introNotebook');
        if (notebook) {
            if (shouldTurnPage && previousScreen.id !== 'scrMenu') {
                Animations.randomizeNotebookPalette(notebook);
            }
            notebook.classList.remove('is-opening-pending', 'is-opening', 'is-rising', 'is-intro');
            const cover = notebook.querySelector('.notebook-cover-face');
            if (cover) {
                cover.inert = false;
                cover.setAttribute('aria-hidden', 'false');
            }
        }
    }

    if (!notebookTransition) {
        document.querySelectorAll('.screen').forEach(screen => screen.classList.remove('active'));
    }
    $(id).classList.add('active');
    if (window.Phone) Phone.refreshScreenControls(id);
    if (notebookTransition) {
        previousScreen.classList.add('notebook-transition-outgoing');
        $(id).classList.add('notebook-transition-incoming');
        if (zoomingIntoLobby) {
            $(id).classList.add('notebook-camera-zoom-in');
            watchScreenTransition($(id));
        } else if (zoomingOutToNotebook) {
            previousScreen.classList.add('notebook-camera-zoom-out');
            $(id).classList.add('notebook-camera-reveal');
            watchScreenTransition(previousScreen);
        } else {
            watchScreenTransition($(id));
        }
    } else if (shouldTurnPage) {
        const screen = $(id);
        screen.classList.add('page-turn-enter');
        watchScreenTransition(screen);
    }
    $(id).scrollTop = 0;
    const phoneLauncherButton = $('phoneLauncherBtn');
    const hiddenPhoneScreens = [
        'scrMenu', 'scrJoin', 'scrLobby', 'scrGambling',
        'scrCoinPhase1', 'scrCoinPhase2', 'scrCoinStage', 'scrCoinReputation',
        'scrSubjectLounge', 'scrSocialMode'
    ];
    if (phoneLauncherButton) {
        phoneLauncherButton.style.display = hiddenPhoneScreens.includes(id) ? 'none' : '';
    }
    alignPhoneLauncherButton($(id));
    window.setTimeout(alignActivePhoneLauncherButton, 900);
    if (window.Phone) {
        if (id === 'scrSubjectLounge') {
            if (!Phone.subjectActive) Phone.openForSubject();
        } else if (id === 'scrSocialMode') {
            Phone.stopEvents();
            if (Phone.activeApp !== 'confessions') {
                Phone.activeApp = null;
                Phone.close();
            }
        } else if (['scrCoinPhase1', 'scrCoinPhase2', 'scrCoinStage', 'scrCoinReputation'].includes(id)) {
            Phone.stopEvents();
            if (Phone.activeApp !== 'coin') {
                Phone.activeApp = null;
                Phone.close();
            }
        } else {
            Phone.stopEvents();
            Phone.homeReturnApp = null;
            Phone.activeApp = null;
            Phone.close();
        }
    }

    if (id === 'scrLobby' && typeof updateLobbySummary === 'function') {
        updateLobbySummary();
    }

    if (id === 'scrWriterInput') resizeWriterInput($('writerInput'));
    
    if (id === 'scrRevealStage') {
        screenTransitionChangeTime = Date.now();
    }

    window.scrollTo(0, 1);
    setTimeout(() => window.scrollTo(0, 1), 50);
}

function alignPhoneLauncherButton(screen) {
    const phoneLauncherButton = $('phoneLauncherBtn');
    if (!phoneLauncherButton || !screen || phoneLauncherButton.style.display === 'none') return;
    phoneLauncherButton.style.top = '';
    const leaveButton = screen.id === 'scrBlackjack'
        ? screen.querySelector('.blackjack-exit-btn')
        : screen.querySelector('.lobby-header .circle-btn:last-child');
    const offsetParent = phoneLauncherButton.offsetParent;
    if (!leaveButton || !offsetParent) return;
    const leaveTop = leaveButton.getBoundingClientRect().top;
    const parentTop = offsetParent.getBoundingClientRect().top;
    phoneLauncherButton.style.top = `${leaveTop - parentTop + offsetParent.scrollTop}px`;
}

function alignActivePhoneLauncherButton() {
    alignPhoneLauncherButton(document.querySelector('.screen.active'));
}

window.addEventListener('resize', alignActivePhoneLauncherButton);

function setCategory(cat, el) {
    if (room.gameMode === 'coin' && CoinMode.isReputationVariant()) {
        CoinMode.selectCategory(cat, el);
        return;
    }
    if (room.gameMode === 'openbox' && typeof Openbox !== 'undefined') {
        Openbox.setCategory(cat);
        return;
    }
    room.currentCategory = cat;
    document.querySelectorAll('.deck-pill').forEach(p => p.classList.remove('active'));
    if (el && el.classList) el.classList.add('active');
    Sound.draw();
    if (typeof Vibrate !== 'undefined' && Vibrate.click) Vibrate.click();
    if (net.role === 'host') broadcastToAll({ type: 'SYNC_CATEGORY', category: cat });
    if (typeof updateLobbySummary === 'function') updateLobbySummary();
}

function confirmNSFWCategorySelection(category) {
    const select = $('lobbyCategorySelect');
    select.value = room.currentCategory;
    confirmNSFW(select, category);
}

function setLobbyCategory(category) {
    if (net.role !== 'host' || room.phase !== 'lobby') return;
    if (room.gameMode === 'classic') {
        if (category === 'NSFW (adults only)') {
            confirmNSFWCategorySelection(category);
            return;
        }
        setCategory(category, null);
    } else if (room.gameMode === 'coin') {
        if (CoinMode.isReputationVariant() && category === 'nsfw') {
            confirmNSFWCategorySelection(category);
            return;
        }
        CoinMode.selectCategory(category, null);
    } else if (room.gameMode === 'openbox') {
        if (category === 'nsfw') {
            confirmNSFWCategorySelection(category);
            return;
        }
        Openbox.setCategory(category);
    } else if (SocialModes.isMode(room.gameMode) &&
        SocialModes.getCategories(room.gameMode).includes(category)) {
        if (category === 'nsfw') {
            confirmNSFWCategorySelection(category);
            return;
        }
        setCategory(category, null);
    } else if (room.gameMode === 'casino' &&
        ['slots', 'blackjack', 'roulette'].includes(category)) {
        if (category !== 'blackjack' && typeof Blackjack !== 'undefined') Blackjack.reset();
        room.casinoCategory = category;
        if (typeof updateLobbyUI === 'function') updateLobbyUI();
        else if (typeof updateLobbySummary === 'function') updateLobbySummary();
        broadcastLobbySettings();
    }
}

function broadcastLobbySettings() {
    if (net.role !== 'host') return;
    broadcastToAll({
        type: 'SYNC_LOBBY',
        players: room.players,
        category: room.currentCategory,
        gameMode: room.gameMode,
        coinCategory: room.coinCategory,
        coinModeConfig: room.coinModeConfig,
        casinoCategory: room.casinoCategory,
        rouletteRepaymentEnabled: room.rouletteRepaymentEnabled,
        gamblingEnabled: room.gamblingEnabled,
        playedQuestions: room.playedQuestions,
        openboxConfig: room.openboxConfig,
        timeLimit: room.timeLimit,
        voteTimeLimit: room.voteTimeLimit,
        maxRounds: room.maxRounds,
        roundCount: room.roundCount
    });
}

function isValidClassicTimerLimit(seconds) {
    return Number.isInteger(seconds) && seconds >= 10 && seconds <= 180 && seconds % 5 === 0;
}

function updateClassicTimerPreview() {
    const writeTime = $('classicWriteSeconds');
    const voteTime = $('classicVoteSeconds');
    const writeOutput = $('classicWriteValue');
    const voteOutput = $('classicVoteValue');
    if (writeTime && writeOutput) writeOutput.textContent = `${writeTime.value} sec`;
    if (voteTime && voteOutput) voteOutput.textContent = `${voteTime.value} sec`;
}

function setClassicTimer(timer, value) {
    if (net.role !== 'host' || room.phase !== 'lobby' ||
        (!['classic', 'confessions', 'reputation'].includes(room.gameMode) &&
            !(room.gameMode === 'coin' && CoinMode.isReputationVariant()))) {
        if (typeof updateLobbySummary === 'function') updateLobbySummary();
        return;
    }
    const field = timer === 'write'
        ? 'timeLimit'
        : timer === 'vote' ? 'voteTimeLimit' : null;
    if (!field) {
        console.error('Ignoring unknown Classic timer setting.', timer);
        return;
    }
    const seconds = Number(value);
    if (!isValidClassicTimerLimit(seconds)) {
        console.error('Ignoring invalid Classic timer value.', value);
        showToast('Choose a time from 10 to 180 seconds in 5-second steps.');
        if (typeof updateLobbySummary === 'function') updateLobbySummary();
        return;
    }
    room[field] = seconds;
    updateClassicTimerPreview();
    broadcastLobbySettings();
}

function syncRoundLimitSelection() {
    document.querySelectorAll('#roundLimitControls [data-round-limit]').forEach(pill => {
        pill.classList.toggle('active', pill.dataset.roundLimit === String(room.maxRounds));
    });
}

function setMaxRounds(n) {
    room.maxRounds = n;
    syncRoundLimitSelection();
    Sound.drawRound();
    if (typeof Vibrate !== 'undefined' && Vibrate.click) Vibrate.click();
    if (net.role === 'host') broadcastToAll({ type: 'SYNC_MAX_ROUNDS', maxRounds: n });
    if (typeof updateLobbySummary === 'function') updateLobbySummary();
}

async function copyRoomId(button) {
    const roomId = ($('lobbyIdLabel')?.innerText || '').trim();
    if (!roomId || roomId === '⌛') {
        showToast('Room ID is not ready yet');
        return;
    }

    let copied = false;
    let copyError = null;
    if (navigator.clipboard && navigator.clipboard.writeText) {
        try {
            await navigator.clipboard.writeText(roomId);
            copied = true;
        } catch (error) {
            copyError = error;
        }
    }

    if (!copied) {
        const textArea = document.createElement('textarea');
        textArea.value = roomId;
        textArea.setAttribute('readonly', '');
        textArea.style.position = 'fixed';
        textArea.style.opacity = '0';
        textArea.style.userSelect = 'text';
        textArea.style.webkitUserSelect = 'text';
        document.body.appendChild(textArea);
        try {
            textArea.select();
            copied = document.execCommand('copy');
        } catch (error) {
            copyError = error;
        } finally {
            textArea.remove();
        }
    }

    if (!copied) {
        console.error('Unable to copy room ID.', copyError);
        showToast('Could not copy Room ID');
        return;
    }

    if (typeof Vibrate !== 'undefined' && Vibrate.click) Vibrate.click();
    if (button) {
        const label = button.querySelector('.copy-room-label');
        const originalLabel = label ? label.innerText : 'Copy Room ID';
        button.classList.add('is-copied');
        button.setAttribute('aria-label', 'Room ID copied');
        if (label) label.innerText = 'Copied!';
        setTimeout(() => {
            button.classList.remove('is-copied');
            button.setAttribute('aria-label', 'Copy Room ID');
            if (label) label.innerText = originalLabel;
        }, 1400);
    }
    showToast('Room ID copied');
}

function sendToPlayer(name, payload) {
    if (name === net.myName) {
        handleData(payload, null);
        return;
    }
    if (net.role !== 'host') return;
    const record = Object.values(net.roster || {}).find(player => player.label === name);
    if (record && record.connected && record.conn && record.conn.open) {
        try {
            record.conn.send(payload);
        } catch (error) {
            console.error(`Could not send a private game update to ${name}.`, error);
        }
    }
}

function finishWritingRound(timedOut = false) {
    if (net.role !== 'host' || !room.roundActive) return;

    clearInterval(roundTimerInterval);
    roundTimerInterval = null;

    if (timedOut) {
        room.activeWriters.forEach(player => {
            if (!room.cards.some(card => card.creator === player)) {
                room.cards.push({
                    id: `card:${JSON.stringify([room.id, room.roundCount, player])}`,
                    text: getRandomTimeoutMessage(),
                    creator: player,
                    timedOut: true,
                    revealed: false,
                    selected: false
                });
            }
        });
    }

    room.roundActive = false;
    for (let index = room.cards.length - 1; index > 0; index--) {
        const swapIndex = Math.floor(Math.random() * (index + 1));
        [room.cards[index], room.cards[swapIndex]] = [room.cards[swapIndex], room.cards[index]];
    }
    beginCommunityVoting();
}

function beginCommunityVoting() {
    if (net.role !== 'host' || room.gameMode === 'coin' || room.phase !== 'writing') return;
    room.phase = 'communityVoting';
    room.communityVotes = {};
    room.communityWinners = [];
    room.voteEligible = room.activeWriters.filter(player => room.players.includes(player));
    const cards = room.cards.map(card => ({ ...card, revealed: true, revealedAt: null, selected: false }));

    room.voteEligible.forEach(player => {
        sendToPlayer(player, { type: 'COMMUNITY_VOTE_START', cards, scores: room.scores });
    });

    room.voteEligible.filter(player => typeof Bots !== 'undefined' && Bots.isBot(player)).forEach(player => {
        const choices = room.cards.map((card, index) => ({ card, index }))
            .filter(entry => !entry.card.timedOut && entry.card.creator !== player);
        if (choices.length) {
            const choice = choices[Math.floor(Math.random() * choices.length)];
            recordCommunityVote(player, choice.index, null);
        }
    });

    const hasVotableCards = room.cards.some(card => !card.timedOut);
    if (!hasVotableCards || room.voteEligible.length === 0 ||
        Object.keys(room.communityVotes).length >= room.voteEligible.length) {
        completeCommunityVoting();
    } else {
        clearTimeout(communityVoteTimeout);
        communityVoteTimeout = setTimeout(completeCommunityVoting, room.voteTimeLimit * 1000);
    }
}

function recordCommunityVote(voter, index, connection) {
    if (net.role !== 'host' || room.gameMode === 'coin' || room.phase !== 'communityVoting') return;
    if (!room.voteEligible.includes(voter) || room.communityVotes[voter] !== undefined) return;
    if (!Number.isInteger(index) || index < 0 || index >= room.cards.length) return;
    const card = room.cards[index];
    if (!card || card.timedOut || card.creator === voter) return;
    if (connection && connection._kickName !== voter) return;

    room.communityVotes[voter] = index;
    if (voter === net.myName) updateMyCommunityVoteMarker(index);
    if (connection) {
        try { connection.send({ type: 'COMMUNITY_VOTE_ACK', index }); }
        catch (error) { console.error(`Could not acknowledge ${voter}'s vote.`, error); }
    } else if (voter === net.myName) {
        handleData({ type: 'COMMUNITY_VOTE_ACK', index }, null);
    }
    if (Object.keys(room.communityVotes).length >= room.voteEligible.length) {
        completeCommunityVoting();
    }
}

function completeCommunityVoting() {
    if (net.role !== 'host' || room.gameMode === 'coin' || room.phase !== 'communityVoting') return;
    clearTimeout(communityVoteTimeout);
    communityVoteTimeout = null;

    const totals = {};
    Object.values(room.communityVotes).forEach(index => {
        if (!room.cards[index] || room.cards[index].timedOut) return;
        totals[index] = (totals[index] || 0) + 1;
    });
    const highest = Math.max(0, ...Object.values(totals));
    const leaders = Object.keys(totals).filter(index => totals[index] === highest);
    room.communityWinners = highest > 0 && leaders.length === 1 ? [Number(leaders[0])] : [];
    room.phase = 'subjectPick';
    const cards = room.cards.map(card => ({
        ...card,
        revealed: true,
        revealedAt: null,
        selected: false,
        communityFavorite: false
    }));
    const selectableCards = room.cards
        .map((card, index) => ({ card, index }))
        .filter(entry => !entry.card.timedOut);

    if (selectableCards.length === 0) {
        finishSubjectPick(null);
        return;
    }

    const subjectPickMessage = {
        type: 'SUBJECT_PICK_START',
        cards,
        prompt: room.currentPrompt
    };
    if (typeof Bots !== 'undefined' && Bots.isBot(room.currentSubject)) {
        handleData(subjectPickMessage, null);
    } else {
        sendToPlayer(room.currentSubject, subjectPickMessage);
    }
    broadcastToAll({ type: 'SUBJECT_PICK_WAIT' });
    communityVoteTimeout = setTimeout(() => {
        communityVoteTimeout = null;
        if (room.phase === 'subjectPick' && selectableCards.length > 0) {
            const selected = selectableCards[Math.floor(Math.random() * selectableCards.length)];
            finishSubjectPick(selected.index);
        }
    }, 60000);
}

function finishSubjectPick(index) {
    if (net.role !== 'host' || room.gameMode === 'coin' || room.phase !== 'subjectPick') return;
    clearTimeout(communityVoteTimeout);
    communityVoteTimeout = null;
    const selected = Number.isInteger(index) && index >= 0 && index < room.cards.length
        ? room.cards[index]
        : null;
    if (selected && selected.timedOut) return;
    if (index !== null && !selected) return;

    room.cards.forEach((card, cardIndex) => {
        card.selected = cardIndex === index;
        card.subjectFavorite = cardIndex === index;
        card.communityFavorite = room.communityWinners.includes(cardIndex);
        card.revealed = true;
        card.revealedAt = null;
    });

    const roundPoints = {};
    const awardRoundPoint = player => {
        if (typeof player === 'string' && player) {
            roundPoints[player] = (roundPoints[player] || 0) + 1;
        }
    };
    room.communityWinners.forEach(cardIndex => awardRoundPoint(room.cards[cardIndex].creator));
    if (selected) awardRoundPoint(selected.creator);
    Object.entries(room.communityVotes).forEach(([voter, cardIndex]) => {
        const bonus = Gambling.getBonuses(voter);
        if (Number.isInteger(cardIndex) && room.cards[cardIndex] && !room.cards[cardIndex].timedOut &&
            bonus && bonus.luckyVote) awardRoundPoint(voter);
    });
    Object.entries(roundPoints).forEach(([player, points]) => {
        const bonus = Gambling.getBonuses(player);
        const multiplier = bonus && bonus.doublePoints ? 2 : 1;
        room.scores[player] = (room.scores[player] || 0) + points * multiplier;
    });

    room.phase = 'results';
    broadcastToAll({
        type: 'ROUND_RESULTS',
        cards: room.cards,
        communityWinners: room.communityWinners,
        scores: room.scores
    });
}

function getSharedCardState(cards) {
    return cards.map(card => ({ ...card, revealed: false, revealedAt: null }));
}

function upsertRoundCard(card) {
    const existing = room.cards.findIndex(existingCard => existingCard.creator === card.creator);
    const revealed = existing >= 0 && room.cards[existing].revealed;
    const revealedAt = existing >= 0 ? room.cards[existing].revealedAt : null;
    const id = card.id || (existing >= 0 && room.cards[existing].id) ||
        `card:${JSON.stringify([room.id, room.roundCount, card.creator])}`;
    const sharedCard = { ...card, id, revealed, revealedAt, selected: existing >= 0 && room.cards[existing].selected };
    if (existing >= 0) room.cards[existing] = sharedCard;
    else room.cards.push(sharedCard);
}

function refreshProgressiveReveal() {
    if (room.cards.length === 0) return;
    if (net.myName === room.currentSubject) return;
    const revealActive = $('scrRevealStage').classList.contains('active');
    if (revealActive) {
        CardSystem.setCards(room.cards);
        updateRevealInstructions();
    }
}

function leaveRoom() {
    clearInterval(roundTimerInterval);
    clearTimeout(communityVoteTimeout);
    roundTimerInterval = null;
    communityVoteTimeout = null;
    if (window.hostWaitInterval) clearInterval(window.hostWaitInterval);
    window.hostWaitInterval = null;
    if (typeof Openbox !== 'undefined') Openbox.reset();
    if (typeof SocialModes !== 'undefined') SocialModes.reset();
    if (typeof CoinMode !== 'undefined') CoinMode.resetSession();
    if (typeof Roulette !== 'undefined') Roulette.reset();
    if (typeof disconnectPeer === 'function') disconnectPeer();
    if (window.CardSystem) CardSystem.setCards([]);
    room = {
        id:'', players:[], currentSubject:'', currentPrompt:'', currentCategory:'Party',
        gameMode: 'classic',
        coinCategory: 'Party',
        coinModeConfig: {
            type: 'coinToss', reputationCategory: 'classic'
        },
        casinoCategory: 'slots',
        rouletteRepaymentEnabled: false,
        openboxConfig: {
            type: 'openAnswer', category: 'classic', submitSeconds: 60, voteSeconds: 45
        },
        gamblingEnabled: true,
        cards:[], timeLimit:45, voteTimeLimit:30, playedQuestions:[],
        scores: {}, subjectCounts: {}, lateJoiners: [], maxRounds: 10,
        roundCount: 0, roundActive: false, activeWriters: [], phase: 'lobby',
        communityVotes: {}, communityWinners: [], voteEligible: [], writerTimes: {}, gamblingDeadlines: {},
        writersReady: [], gamblingDone: []
    };
    if (typeof Gambling !== 'undefined') Gambling.reset(0, [], '');
    
    $('hostOnlyControls').style.display = 'none';
    $('hostStartBtn').style.display = 'none';
    $('clientWaitNotice').style.display = 'none';
    $('botAddBtn').style.display = 'none';
    $('writerInput').value = "";
    $('cardsWrapper').innerHTML = '';
    $('revealPromptLabel').innerText = '';
    
    showScreen('scrMenu');
    if (typeof Vibrate !== 'undefined' && Vibrate.click) Vibrate.click();
}

function returnToLobby() {
    if (net.role !== 'host' || (room.phase !== 'results' && room.phase !== 'gameover')) return;
    clearInterval(roundTimerInterval);
    clearTimeout(communityVoteTimeout);
    if (window.hostWaitInterval) clearInterval(window.hostWaitInterval);
    window.hostWaitInterval = null;
    roundTimerInterval = null;
    communityVoteTimeout = null;
    room.currentSubject = '';
    room.currentPrompt = '';
    room.cards = [];
    room.subjectCounts = {};
    room.playedQuestions = [];
    room.scores = {};
    room.lateJoiners = [];
    room.activeWriters = [];
    room.communityVotes = {};
    room.communityWinners = [];
    room.voteEligible = [];
    room.writerTimes = {};
    room.gamblingDeadlines = {};
    room.writersReady = [];
    room.gamblingDone = [];
    room.roundCount = 0;
    room.roundActive = false;
    room.phase = 'lobby';
    Gambling.reset(0, [], '');
    if (typeof SocialModes !== 'undefined') SocialModes.reset();
    CoinMode.resetSession();
    broadcastToAll({
        type: 'RETURN_TO_LOBBY',
        players: room.players,
        category: room.currentCategory,
        gameMode: room.gameMode,
        coinCategory: room.coinCategory,
        coinModeConfig: room.coinModeConfig,
        casinoCategory: room.casinoCategory,
        rouletteRepaymentEnabled: room.rouletteRepaymentEnabled,
        gamblingEnabled: room.gamblingEnabled,
        maxRounds: room.maxRounds
    });
}

// ── WORD COUNTER ─────────────────────────────────────────────
function resizeWriterInput(textarea) {
    if (!textarea) return;
    textarea.style.height = 'auto';
    const maxHeight = parseFloat(getComputedStyle(textarea).maxHeight);
    textarea.style.height = `${Math.min(textarea.scrollHeight, Number.isFinite(maxHeight) ? maxHeight : textarea.scrollHeight)}px`;
}

document.addEventListener('DOMContentLoaded', () => {
    const wi = $('writerInput');
    const cc = $('charCount');
    if (wi && cc) {
        resizeWriterInput(wi);
        wi.addEventListener('input', function() {
            let wordsCount = (this.value.match(/\S+/g) || []).length;
            if (wordsCount > 120) {
                let matched = this.value.match(/^(\s*\S+){120}/);
                if (matched) {
                    this.value = matched[0];
                    wordsCount = 120;
                }
            }
            resizeWriterInput(this);
            cc.innerText = `${wordsCount} / 120 words`;
        });
    }
});

// ── TOAST NOTIFICATION ────────────────────────────────────────────────────────
function showToast(msg) {
    let existing = document.getElementById('gameToast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'gameToast';
    toast.className = 'game-toast';
    toast.innerText = msg;
    document.querySelector('.app-container').appendChild(toast);

    requestAnimationFrame(() => {
        requestAnimationFrame(() => { toast.classList.add('visible'); });
    });

    setTimeout(() => {
        toast.classList.remove('visible');
        setTimeout(() => { if (toast.parentNode) toast.remove(); }, 400);
    }, 3500);
}

// ── NETWORK MESSAGE HANDLING ─────────────────────────────────────────────────
function handleData(data, connection) {
    if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;

    if (net.role === 'host' && connection) {
        const player = connection._playerId && net.roster[connection._playerId];
        if (data.type === 'JOIN') {
            if (player) return;
        } else if (!player || player.conn !== connection || !player.connected) {
            return;
        }

        if (data.type !== 'JOIN' &&
            !['REQUEST_NEXT_ROUND', 'SUBMIT_CARD', 'SELECT_CARD', 'COMMUNITY_VOTE', 'SPIN_REQUEST', 'GAMBLE_DONE', 'USE_TIME_BOOST',
                'BLACKJACK_OPEN', 'BLACKJACK_JOIN', 'BLACKJACK_LEAVE', 'BLACKJACK_START', 'BLACKJACK_ACTION',
                'BLACKJACK_END', 'OPENBOX_ACTION', 'CONFESSION_SUBJECT', 'CONFESSION_ANSWER',
                'CONFESSION_GUESS', 'COIN_REPUTATION_VOTE',
                'ROULETTE_BET', 'ROULETTE_CLEAR', 'ROULETTE_LOCK', 'ROULETTE_CALL_LOAN',
                'ROULETTE_CANCEL_LOAN_CALL'].includes(data.type)) {
            return;
        }
    } else if (net.role === 'client' && connection && connection !== net.conn) {
        return;
    }

    if (data.type.startsWith('OPENBOX_') && typeof Openbox !== 'undefined') {
        Openbox.handleNetwork(data, connection);
        return;
    }
    if (typeof SocialModes !== 'undefined' && SocialModes.handles(data.type)) {
        SocialModes.handleNetwork(data, connection);
        return;
    }
    if (typeof Roulette !== 'undefined' && Roulette.handles(data.type)) {
        Roulette.handleNetwork(data, connection);
        return;
    }

    if (data.type === 'JOIN' && net.role === 'host') {
        if (!connection) return; // a JOIN only ever arrives over a real connection

        // Identity comes from the Insight Player ID in the handshake - never from the
        // display name. attachPlayerConnection() (networking.js) says whether this ID
        // is a player we already have (REJOIN) or a new one (JOIN).
        const who = attachPlayerConnection(connection, data.playerId, data.name);
        const label = who.label;

        // Tell the client which label it plays under (may differ from the typed name if
        // that name was already taken) and whether the host recognised it.
        connection.send({ type: 'JOIN_ACK', label, playerId: who.playerId, rejoined: who.rejoined });

        if (who.rejoined) {
            // Same player on a new connection. Nothing about the game changes: same roster
            // entry, score, role, submission and round membership. Explicitly NOT the
            // late-join path (no lateJoiners entry, no CATCH_UP, no PLAYER_JOINED_LATE).
            if (!(label in room.scores)) room.scores[label] = 0;
            if (SocialModes.isMode(room.gameMode)) {
                SocialModes.sendStateToConnection(connection, label);
            } else if (room.gameMode === 'openbox' && Openbox.state) {
                Openbox.sendStateToConnection(connection, label);
            } else if (room.gameMode === 'casino' && room.casinoCategory === 'roulette' &&
                Roulette.isActive()) {
                Roulette.sendStateToConnection(connection, label);
            } else if (room.gameMode !== 'coin') {
                connection.send(buildRejoinSync(label));
            } else if (coinState.active) {
                connection.send(CoinMode.getSyncState(label));
            } else if (room.phase === 'lobby') {
                connection.send({
                    type: 'SYNC_LOBBY',
                    players: room.players,
                    category: room.currentCategory,
                    gameMode: room.gameMode,
                    coinCategory: room.coinCategory,
                    coinModeConfig: room.coinModeConfig,
                    casinoCategory: room.casinoCategory,
                    rouletteRepaymentEnabled: room.rouletteRepaymentEnabled,
                    gamblingEnabled: room.gamblingEnabled,
                    playedQuestions: room.playedQuestions,
                    openboxConfig: room.openboxConfig,
                    timeLimit: room.timeLimit,
                    voteTimeLimit: room.voteTimeLimit,
                    maxRounds: room.maxRounds,
                    roundCount: room.roundCount,
                    scores: room.scores,
                    lateJoiners: room.lateJoiners
                });
            }
            if (room.phase === 'lobby' && typeof Blackjack !== 'undefined') Blackjack.sendStateTo(label);
            broadcastToAll({ type: 'PLAYER_STATUS', name: label, status: 'rejoined' });
            return;
        }

        // Genuinely new player.
        room.players.push(label);
        if (!(label in room.scores)) room.scores[label] = 0;

        if (room.gameMode === 'casino' && room.casinoCategory === 'roulette' &&
            Roulette.isActive()) {
            Roulette.addPlayerForNextRound(label);
            Roulette.sendStateToConnection(connection, label);
        } else if (room.gameMode === 'openbox' && Openbox.state) {
            if (!room.lateJoiners.includes(label)) room.lateJoiners.push(label);
            Openbox.sendStateToConnection(connection, label);
            broadcastToAll({
                type: 'PLAYER_JOINED_LATE',
                name: label,
                players: room.players,
                lateJoiners: room.lateJoiners,
                scores: room.scores
            });
        } else if (SocialModes.isMode(room.gameMode) && room.phase !== 'lobby') {
            if (room.roundActive && !room.lateJoiners.includes(label)) room.lateJoiners.push(label);
            SocialModes.sendStateToConnection(connection, label);
            broadcastToAll({
                type: 'PLAYER_JOINED_LATE',
                name: label,
                players: room.players,
                lateJoiners: room.lateJoiners,
                scores: room.scores
            });
        } else if (room.gameMode === 'coin' && CoinMode.isReputationVariant() && coinState.active) {
            if (room.roundActive && !room.lateJoiners.includes(label)) {
                room.lateJoiners.push(label);
            }
            broadcastToAll({
                type: 'PLAYER_JOINED_LATE',
                name: label,
                players: room.players,
                lateJoiners: room.lateJoiners,
                scores: room.scores
            });
        } else if (room.roundActive) {
            if (!room.lateJoiners.includes(label)) room.lateJoiners.push(label);

            connection.send({
                type: 'CATCH_UP',
                subject: room.currentSubject,
                prompt: room.currentPrompt,
                category: room.currentCategory,
                cards: [],
                scores: room.scores,
                lateJoiners: room.lateJoiners,
                maxRounds: room.maxRounds,
                roundCount: room.roundCount
            });

            broadcastToAll({
                type: 'PLAYER_JOINED_LATE',
                name: label,
                players: room.players,
                lateJoiners: room.lateJoiners,
                scores: room.scores
            });
        } else {
            broadcastToAll({
                type: 'SYNC_LOBBY',
                players: room.players,
                category: room.currentCategory,
                gameMode: room.gameMode,
                coinCategory: room.coinCategory,
                coinModeConfig: room.coinModeConfig,
                casinoCategory: room.casinoCategory,
                rouletteRepaymentEnabled: room.rouletteRepaymentEnabled,
                gamblingEnabled: room.gamblingEnabled,
                playedQuestions: room.playedQuestions,
                openboxConfig: room.openboxConfig,
                timeLimit: room.timeLimit,
                voteTimeLimit: room.voteTimeLimit,
                maxRounds: room.maxRounds,
                roundCount: room.roundCount,
                scores: room.scores,
                lateJoiners: room.lateJoiners
            });
            if (typeof updateLobbyUI === 'function') updateLobbyUI();
        }
        if (room.phase === 'lobby' && typeof Blackjack !== 'undefined') Blackjack.broadcastState();

        if (room.gameMode === 'coin' && coinState.active) {
            connection.send(CoinMode.getSyncState(label));
        }
    }
    else if (data.type === 'SYNC_LOBBY') {
        room.players = data.players;
        room.currentCategory = data.category;
        if (data.gameMode) room.gameMode = data.gameMode;
        if (typeof data.coinCategory === 'string') room.coinCategory = data.coinCategory;
        if (data.coinModeConfig && typeof CoinMode !== 'undefined') {
            CoinMode.applyLobbyConfig(data.coinModeConfig);
        }
        if (typeof data.casinoCategory === 'string') room.casinoCategory = data.casinoCategory;
        if (typeof data.rouletteRepaymentEnabled === 'boolean') {
            room.rouletteRepaymentEnabled = data.rouletteRepaymentEnabled;
        }
        if ((room.gameMode !== 'casino' || room.casinoCategory !== 'blackjack') &&
            typeof Blackjack !== 'undefined') Blackjack.reset();
        if (typeof data.gamblingEnabled === 'boolean') room.gamblingEnabled = data.gamblingEnabled;
        if (data.openboxConfig && typeof Openbox !== 'undefined') Openbox.applyLobbyConfig(data.openboxConfig);
        if (data.timeLimit !== undefined) {
            if (isValidClassicTimerLimit(data.timeLimit)) room.timeLimit = data.timeLimit;
            else console.error('Ignoring invalid Classic write-time setting in lobby sync.', data.timeLimit);
        }
        if (data.voteTimeLimit !== undefined) {
            if (isValidClassicTimerLimit(data.voteTimeLimit)) room.voteTimeLimit = data.voteTimeLimit;
            else console.error('Ignoring invalid Classic vote-time setting in lobby sync.', data.voteTimeLimit);
        }
        room.playedQuestions = data.playedQuestions || [];
        if (data.maxRounds !== undefined) room.maxRounds = data.maxRounds;
        if (data.roundCount !== undefined) room.roundCount = data.roundCount;
        if (data.scores !== undefined) room.scores = data.scores;
        if (data.lateJoiners !== undefined) room.lateJoiners = data.lateJoiners;
        if (typeof updateLobbyUI === 'function') updateLobbyUI();
        Gambling.renderSetting();
    }
    else if (data.type === 'BLACKJACK_SYNC') {
        if (net.role !== 'host' && typeof Blackjack !== 'undefined') Blackjack.receivePublicState(data);
    }
    else if (data.type === 'BLACKJACK_HAND') {
        if (typeof Blackjack !== 'undefined') Blackjack.receivePrivateHand(data);
    }
    else if (data.type === 'BLACKJACK_RESET') {
        if (typeof Blackjack !== 'undefined') Blackjack.reset();
    }
    else if (data.type === 'CASINO_SLOT_OPEN') {
        if (room.gameMode === 'casino' && room.casinoCategory === 'slots' &&
            room.phase === 'lobby' && typeof CasinoSlot !== 'undefined') {
            CasinoSlot.open();
        }
    }
    else if (data.type === 'ROULETTE_OPEN') {
        if (net.role === 'host' && room.gameMode === 'casino' &&
            room.casinoCategory === 'roulette' && room.phase === 'lobby' &&
            typeof Roulette !== 'undefined') Roulette.open();
    }
    else if (['BLACKJACK_OPEN', 'BLACKJACK_JOIN', 'BLACKJACK_LEAVE', 'BLACKJACK_START',
        'BLACKJACK_ACTION', 'BLACKJACK_END'].includes(data.type) && net.role === 'host') {
        if (typeof Blackjack !== 'undefined') Blackjack.handleHostMessage(data, connection);
    }
    else if (data.type === 'SYNC_CATEGORY') {
        room.currentCategory = data.category;
        if (typeof updateLobbySummary === 'function') updateLobbySummary();
    }
    else if (data.type === 'SYNC_COIN_CATEGORY') {
        room.coinCategory = data.category;
        if (typeof updateLobbySummary === 'function') updateLobbySummary();
    }
    else if (data.type === 'SYNC_MAX_ROUNDS') {
        room.maxRounds = data.maxRounds;
        if (typeof updateLobbySummary === 'function') updateLobbySummary();
    }
    else if (data.type === 'SYNC_GAMBLING') {
        room.gamblingEnabled = !!data.enabled;
        Gambling.renderSetting();
    }
    else if (data.type === 'START_ROUND') {
        if (typeof Blackjack !== 'undefined') Blackjack.reset();
        clearTimeout(communityVoteTimeout);
        communityVoteTimeout = null;
        room.currentSubject  = data.subject;
        room.currentPrompt   = data.prompt;
        room.currentCategory = data.category;
        if (data.rawQuestion) {
            room.playedQuestions.push(data.rawQuestion);
        }
        if (data.roundCount !== undefined) room.roundCount = data.roundCount;
        if (data.lateJoiners !== undefined) room.lateJoiners = data.lateJoiners;
        room.activeWriters = room.players.filter(player => player !== room.currentSubject && !room.lateJoiners.includes(player));
        room.cards = [];
        room.roundActive = true;
        room.phase = 'writing';
        room.gamblingEnabled = data.gamblingEnabled !== false;
        room.communityVotes = {};
        room.communityWinners = [];
        room.voteEligible = [];
        room.writerTimes = {};
        room.gamblingDeadlines = {};
        room.writersReady = [];
        room.gamblingDone = [];
        if (typeof Gambling !== 'undefined') Gambling.reset(room.roundCount, room.players, room.currentSubject);
        startRoundExecution();
    }
    else if (data.type === 'REQUEST_NEXT_ROUND' && net.role === 'host') {
        if (room.phase !== 'results' || connection && connection._kickName !== room.currentSubject) return;
        if (window.hostWaitInterval) {
            clearInterval(window.hostWaitInterval);
            window.hostWaitInterval = null;
        }
        broadcastStartRound();
    }
    else if (data.type === 'SUBMIT_CARD' && net.role === 'host') {
        if (!room.roundActive) return;
        const creator = connection ? connection._kickName : data.creator;
        if (!room.activeWriters.includes(creator) || typeof data.text !== 'string') return;
        if (connection) {
            if (room.gamblingEnabled && !room.gamblingDone.includes(creator)) {
                try { connection.send({ type: 'SPIN_REQUIRED' }); }
                catch (error) { console.error(`Could not notify ${creator} that a spin is required.`, error); }
                return;
            }
        }
        if (!room.cards.some(c => c.creator === creator)) {
            const timedOut = !connection && data.timedOut === true;
            const text = timedOut ? getRandomTimeoutMessage() : data.text.trim();
            if (!text) return;
            const card = { text, creator, timedOut, revealed: false, selected: false };
            upsertRoundCard(card);
            broadcastToConnections({
                type: 'SUBMISSION_PROGRESS',
                count: room.cards.length,
                total: room.activeWriters.length
            });
            room.activeWriters.filter(player => room.cards.some(entry => entry.creator === player))
                .forEach(player => sendToPlayer(player, {
                    type: 'CARD_VISIBILITY_SYNC',
                    cards: getSharedCardState(room.cards),
                    count: room.cards.length,
                    total: room.activeWriters.length
                }));
            $('submissionTrackLabel').innerText = `${room.cards.length} of ${room.activeWriters.length} cards locked in...`;
            if (room.cards.length >= room.activeWriters.length) {
                finishWritingRound();
            }
        }
    }
    else if (data.type === 'CARD_VISIBILITY_SYNC') {
        if (net.myName === room.currentSubject || !Array.isArray(data.cards)) return;
        const revealState = new Map(room.cards.map(card => [card.creator, {
            revealed: card.revealed,
            revealedAt: card.revealedAt
        }]));
        room.cards = data.cards.map(card => {
            const local = revealState.get(card.creator);
            return {
                ...card,
                revealed: !!(local && local.revealed),
                revealedAt: local ? local.revealedAt : null
            };
        });
        if (data.count !== undefined && data.total !== undefined && $('submissionTrackLabel')) {
            $('submissionTrackLabel').innerText = `${data.count} of ${data.total} cards locked in...`;
        }
        const hasSubmitted = room.cards.some(card => card.creator === net.myName);
        if (hasSubmitted) {
            $('lockInBtn').disabled = true;
            $('lockInBtn').innerText = 'Locked';
            Gambling.render();
            if ($('scrWriterInput').classList.contains('active')) {
                renderRevealStage();
                return;
            }
        }
        refreshProgressiveReveal();
    }
    else if (data.type === 'SUBMISSION_PROGRESS') {
        if (data.count !== undefined && data.total !== undefined && $('submissionTrackLabel')) {
            $('submissionTrackLabel').innerText = `${data.count} of ${data.total} cards locked in...`;
        }
    }
    else if (data.type === 'COMMUNITY_VOTE_START') {
        if (room.gameMode === 'coin' || net.myName === room.currentSubject || !Array.isArray(data.cards)) return;
        room.cards = data.cards;
        room.phase = 'communityVoting';
        room.roundActive = false;
        room.voteEligible = room.activeWriters.slice();
        room.communityVotes = {};
        $('revealPromptLabel').innerText = room.currentPrompt;
        renderRevealStage();
    }
    else if (data.type === 'COMMUNITY_VOTE' && net.role === 'host') {
        if (room.gameMode === 'coin') return;
        const voter = connection ? connection._kickName : data.voter;
        if (!connection && voter !== net.myName && !(typeof Bots !== 'undefined' && Bots.isBot(voter))) return;
        recordCommunityVote(voter, data.index, connection);
    }
    else if (data.type === 'COMMUNITY_VOTE_ACK') {
        if (net.role !== 'host') {
            room.communityVotes = room.communityVotes || {};
            if (Number.isInteger(data.index) && data.index >= 0 && data.index < room.cards.length) {
                room.communityVotes[net.myName] = data.index;
                updateMyCommunityVoteMarker(data.index);
            }
        }
        updateRevealInstructions();
    }
    else if (data.type === 'SUBJECT_PICK_START') {
        const botSubjectOnHost = net.role === 'host' &&
            typeof Bots !== 'undefined' && Bots.isBot(room.currentSubject);
        if (room.gameMode === 'coin' ||
            (net.myName !== room.currentSubject && !botSubjectOnHost) || !Array.isArray(data.cards)) return;
        room.cards = data.cards;
        room.phase = 'subjectPick';
        room.roundActive = false;
        renderRevealStage();
    }
    else if (data.type === 'SUBJECT_PICK_WAIT') {
        if (room.gameMode === 'coin') return;
        room.phase = 'subjectPick';
        room.roundActive = false;
        Gambling.render();
        updateRevealInstructions();
    }
    else if (data.type === 'ROUND_RESULTS') {
        if (room.gameMode === 'coin') return;
        if (!Array.isArray(data.cards)) return;
        room.cards = data.cards;
        room.communityWinners = Array.isArray(data.communityWinners) ? data.communityWinners : [];
        if (data.scores) room.scores = data.scores;
        room.phase = 'results';
        room.roundActive = false;
        renderRevealStage();
    }
    else if (data.type === 'SPIN_REQUEST' && net.role === 'host') {
        const player = connection ? connection._kickName : data.player;
        if (room.gameMode === 'coin' || !room.gamblingEnabled || !room.roundActive || room.phase !== 'writing' ||
            (!connection && player !== net.myName) || player === room.currentSubject ||
            !room.activeWriters.includes(player)) return;
        if (room.cards.some(card => card.creator === player)) return;
        const result = Gambling.roll(player);
        if (!result) return;
        if (connection) {
            try { connection.send({ type: 'SPIN_RESULT', ...result }); }
            catch (error) { console.error(`Could not send slot result to ${player}.`, error); }
        } else {
            handleData({ type: 'SPIN_RESULT', ...result }, null);
        }
    }
    else if (data.type === 'GAMBLE_DONE' && net.role === 'host') {
        const player = connection ? connection._kickName : data.player;
        if (room.gameMode === 'coin' || !room.gamblingEnabled || !room.roundActive || room.phase !== 'writing' ||
            (!connection && player !== net.myName) ||
            player === room.currentSubject || !room.activeWriters.includes(player)) return;
        const spinState = Gambling.getBonuses(player);
        if (!spinState || room.gamblingDone.includes(player) ||
            spinState.readyAt > Date.now() ||
            (!data.skipped && (spinState.spinsUsed < 1 || spinState.spinsRemaining > 0))) return;
        if (data.skipped) spinState.spinsRemaining = 0;

        room.gamblingDone.push(player);
        if (room.activeWriters.includes(player)) {
            if (!room.writersReady.includes(player)) room.writersReady.push(player);
            sendToPlayer(player, { type: 'TIMER_TICK', t: room.writerTimes[player] });
        }
        sendToPlayer(player, {
            type: 'GAMBLE_DONE_ACK',
            spinsRemaining: spinState.spinsRemaining,
            storedTime: spinState.storedTime,
            extraSpinAwarded: spinState.extraSpinAwarded,
            skipped: !!data.skipped
        });
    }
    else if (data.type === 'GAMBLE_DONE_ACK') {
        room.gamblingDone = room.gamblingDone || [];
        if (!room.gamblingDone.includes(net.myName)) room.gamblingDone.push(net.myName);
        room.writersReady = room.writersReady || [];
        if (room.activeWriters.includes(net.myName) && !room.writersReady.includes(net.myName)) {
            room.writersReady.push(net.myName);
        }
        Gambling.localState.requestPending = false;
        Gambling.localState.timeBoostPending = false;
        if (Number.isInteger(data.spinsRemaining)) Gambling.localState.spinsRemaining = data.spinsRemaining;
        if (Number.isFinite(data.storedTime)) {
            Gambling.localState.storedTime = Math.max(0, Math.min(15, data.storedTime));
        }
        const localBonus = Gambling.getBonuses(net.myName);
        if (localBonus) {
            localBonus.spinsRemaining = Gambling.localState.spinsRemaining;
            localBonus.storedTime = Gambling.localState.storedTime;
        }
        showRoundGameplayScreen();
        Gambling.render();
    }
    else if (data.type === 'USE_TIME_BOOST' && net.role === 'host') {
        const player = connection ? connection._kickName : data.player;
        if (room.gameMode === 'coin' || !room.gamblingEnabled || !room.roundActive || room.phase !== 'writing' ||
            (!connection && player !== net.myName) || !room.activeWriters.includes(player) ||
            !room.writersReady.includes(player) ||
            room.cards.some(card => card.creator === player)) return;
        const state = Gambling.getBonuses(player);
        if (!state || state.storedTime < 15 || !Number.isFinite(room.writerTimes[player])) return;

        state.storedTime = 0;
        room.writerTimes[player] += 15;
        sendToPlayer(player, { type: 'TIME_BOOST_USED', storedTime: 0, time: room.writerTimes[player] });
    }
    else if (data.type === 'TIME_BOOST_USED') {
        Gambling.localState.timeBoostPending = false;
        Gambling.localState.storedTime = Math.max(0, Math.min(15, Number(data.storedTime) || 0));
        const localBonus = Gambling.getBonuses(net.myName);
        if (localBonus) localBonus.storedTime = Gambling.localState.storedTime;
        handleData({ type: 'TIMER_TICK', t: data.time }, null);
        Gambling.render();
    }
    else if (data.type === 'SPIN_RESULT') {
        Gambling.showResult(data);
    }
    else if (data.type === 'SPIN_REQUIRED') {
        showScreen('scrGambling');
        if (window.Phone) Phone.openLuckyDraw();
        showToast('Your spin is still pending. Start it or skip to continue.');
    }
    else if (data.type === 'GO_TO_REVEAL') {
        const localRevealState = new Map(room.cards.map(card => [card.creator, {
            revealed: card.revealed,
            revealedAt: card.revealedAt
        }]));
        room.cards = (data.cards || []).map(card => {
            const localState = localRevealState.get(card.creator);
            return {
                ...card,
                revealed: !!(localState && localState.revealed),
                revealedAt: localState ? localState.revealedAt : null
            };
        });
        if (data.scores !== undefined) room.scores = data.scores;
        room.roundActive = false;
        clearInterval(roundTimerInterval);
        renderRevealStage();
    }
    else if (data.type === 'SELECT_CARD') {
        if (net.role === 'host') {
            if (room.gameMode === 'coin') return;
            if (connection && connection._kickName !== room.currentSubject) return;
            if (!connection && net.myName !== room.currentSubject &&
                !(typeof Bots !== 'undefined' && Bots.isBot(room.currentSubject))) return;
            if (room.phase !== 'subjectPick') return;
        }
        if (!Number.isInteger(data.index)) return;
        if (net.role === 'host') {
            finishSubjectPick(data.index);
        }
    }
    else if (data.type === 'SYNC_SCORES') {
        room.scores = data.scores;
    }
    else if (data.type === 'TIMER_TICK') {
        if (Number.isFinite(data.t) && data.t >= 0) {
            const minutes = Math.floor(data.t / 60);
            const seconds = data.t % 60;
            document.querySelectorAll('.timer-display').forEach(d => {
                d.innerText = `${minutes}:${seconds.toString().padStart(2, '0')}`;
            });
        }
    }
    else if (data.type === 'GAME_OVER') {
        if (data.scores !== undefined) room.scores = data.scores;
        if (data.lateJoiners !== undefined) room.lateJoiners = data.lateJoiners;
        room.phase = 'gameover';
        executeGameOverUI();
    }
    else if (data.type === 'RETURN_TO_LOBBY') {
        clearInterval(roundTimerInterval);
        clearTimeout(communityVoteTimeout);
        if (window.hostWaitInterval) clearInterval(window.hostWaitInterval);
        window.hostWaitInterval = null;
        roundTimerInterval = null;
        communityVoteTimeout = null;
        if (Array.isArray(data.players)) room.players = data.players;
        if (data.category) room.currentCategory = data.category;
        if (data.gameMode) room.gameMode = data.gameMode;
        if (typeof data.coinCategory === 'string') room.coinCategory = data.coinCategory;
        if (data.coinModeConfig && typeof CoinMode !== 'undefined') {
            CoinMode.applyLobbyConfig(data.coinModeConfig);
        }
        if (typeof data.casinoCategory === 'string') room.casinoCategory = data.casinoCategory;
        if (typeof data.rouletteRepaymentEnabled === 'boolean') {
            room.rouletteRepaymentEnabled = data.rouletteRepaymentEnabled;
        }
        if (typeof data.gamblingEnabled === 'boolean') room.gamblingEnabled = data.gamblingEnabled;
        if (data.openboxConfig && typeof Openbox !== 'undefined') {
            Openbox.applyLobbyConfig(data.openboxConfig);
        }
        if (data.maxRounds !== undefined) room.maxRounds = data.maxRounds;
        room.currentSubject = '';
        room.currentPrompt = '';
        room.cards = [];
        room.subjectCounts = {};
        room.playedQuestions = [];
        room.scores = {};
        room.lateJoiners = [];
        room.activeWriters = [];
        room.communityVotes = {};
        room.communityWinners = [];
        room.voteEligible = [];
        room.writerTimes = {};
        room.gamblingDeadlines = {};
        room.writersReady = [];
        room.gamblingDone = [];
        room.activeWriters = [];
        room.roundCount = 0;
        room.roundActive = false;
        room.phase = 'lobby';
        if (typeof Gambling !== 'undefined') Gambling.reset(0, [], '');
        if (typeof Blackjack !== 'undefined') Blackjack.reset();
        if (typeof Openbox !== 'undefined') Openbox.reset();
        if (typeof SocialModes !== 'undefined') SocialModes.reset();
        if (typeof CoinMode !== 'undefined') CoinMode.resetSession();
        if (window.CardSystem) CardSystem.setCards([]);
        $('writerInput').value = '';
        $('cardsWrapper').innerHTML = '';
        $('revealPromptLabel').innerText = '';
        $('nextRoundBtn').style.display = 'none';
        $('returnLobbyBtn').style.display = 'none';
        if (typeof updateLobbyUI === 'function') updateLobbyUI();
        Gambling.renderSetting();
        showScreen('scrLobby');
    }
    else if (data.type === 'KICKED') {
        leaveRoom();
        alert("You were removed from the room by the host.");
    }
    else if (data.type === 'CATCH_UP') {
        room.currentSubject  = data.subject;
        room.currentPrompt   = data.prompt;
        room.currentCategory = data.category;
        room.cards           = data.cards || [];
        room.scores          = data.scores || {};
        room.lateJoiners     = data.lateJoiners || [];
        room.communityVotes = {};
        room.maxRounds       = data.maxRounds || room.maxRounds;
        room.roundCount      = data.roundCount || room.roundCount;
        room.roundActive     = true;
        room.phase           = 'writing';
        room.activeWriters   = room.players.filter(player => player !== room.currentSubject && !room.lateJoiners.includes(player));

        $('revealPromptLabel').innerText  = room.currentPrompt;
        $('revealInstructions').innerText = `You joined mid-round - sit tight for the next one!`;
        $('nextRoundBtn').style.display   = 'none';

        const container = $('cardsWrapper');
        container.innerHTML = `
            <div class="late-join-notice">
                Round in progress...<br>
                <span>You'll be a full player starting next round.</span>
            </div>
        `;
        showScreen('scrRevealStage');
    }
    else if (data.type === 'REJOIN_SYNC') {
        // Host's authoritative snapshot for a player it recognised by Player ID. Applied
        // idempotently, so it works both after a brief drop (local state still there) and
        // after a page reload (local state gone).
        if (net.role === 'host') return;
        if (data.label) net.myName = data.label;

        const onWriteScreen = $('scrWriterInput').classList.contains('active') ||
                              $('scrSubjectLounge').classList.contains('active');
        const sameRound = onWriteScreen && room.roundCount === data.roundCount && room.currentPrompt === data.prompt;

        room.players         = data.players || room.players;
        room.currentSubject  = data.subject;
        room.currentPrompt   = data.prompt;
        room.currentCategory = data.category;
        if (data.gameMode) room.gameMode = data.gameMode;
        if (typeof data.casinoCategory === 'string') room.casinoCategory = data.casinoCategory;
        if (typeof data.rouletteRepaymentEnabled === 'boolean') {
            room.rouletteRepaymentEnabled = data.rouletteRepaymentEnabled;
        }
        if ((room.gameMode !== 'casino' || room.casinoCategory !== 'blackjack') &&
            typeof Blackjack !== 'undefined') Blackjack.reset();
        room.playedQuestions = data.playedQuestions || [];
        room.cards           = data.cards || [];
        room.scores          = data.scores || {};
        room.lateJoiners     = data.lateJoiners || [];
        room.communityVotes = {};
        room.activeWriters   = room.players.filter(player => player !== room.currentSubject && !room.lateJoiners.includes(player));
        room.voteEligible    = room.activeWriters.slice();
        if (data.maxRounds !== undefined) room.maxRounds = data.maxRounds;
        if (data.roundCount !== undefined) room.roundCount = data.roundCount;
        room.roundActive     = (data.phase === 'writing');
        room.phase           = data.phase || 'lobby';
        room.writerTimes     = {};
        room.gamblingDeadlines = {};
        room.gamblingDone = data.gamblingDone ? [net.myName] : [];
        if (data.gambling) Gambling.syncLocal(data.gambling);
        else if (room.phase === 'lobby') Gambling.reset(0, [], '');
        if (room.phase === 'writing' && Number.isFinite(data.writerTimeRemaining)) {
            handleData({ type: 'TIMER_TICK', t: data.writerTimeRemaining }, null);
        }

        if (data.phase === 'writing') {
            if (room.lateJoiners.includes(net.myName)) {
                // Joined late this round and dropped: still a spectator until next round.
                handleData({
                    type: 'CATCH_UP', subject: data.subject, prompt: data.prompt, category: data.category,
                    cards: [], scores: data.scores, lateJoiners: data.lateJoiners,
                    maxRounds: data.maxRounds, roundCount: data.roundCount
                }, null);
            } else if (room.gamblingEnabled && !data.gamblingDone) {
                showScreen('scrGambling');
                if (window.Phone) Phone.openLuckyDraw();
                if (data.gamblingOutcome) Gambling.showResult(data.gamblingOutcome);
            } else if (data.hasSubmitted) {
                renderRevealStage();
            } else {
                restoreWritingScreen(sameRound, !!data.hasSubmitted, data.cardCount || 0, data.totalWriters || 0);
            }
        } else if (data.phase === 'communityVoting' && net.myName === room.currentSubject) {
            showScreen('scrSubjectLounge');
        } else if (['communityVoting', 'subjectPick', 'results', 'reveal'].includes(data.phase)) {
            if (data.hasVoted) {
                room.communityVotes[net.myName] = Number.isInteger(data.votedCardIndex)
                    ? data.votedCardIndex
                    : true;
            }
            renderRevealStage();
        } else if (data.phase === 'gameover') {
            executeGameOverUI();
        } else {
            if (typeof updateLobbyUI === 'function') updateLobbyUI();
            showScreen('scrLobby');
        }
    }
    else if (data.type === 'PLAYER_STATUS') {
        if (data.name === net.myName) return;
        if (data.status === 'disconnected') showToast(`${data.name} disconnected`);
        else if (data.status === 'rejoined') {
            showToast(`${data.name} rejoined`);
            if (typeof Vibrate !== 'undefined' && Vibrate.tap) Vibrate.tap();
        }
    }
    else if (data.type === 'PLAYER_JOINED_LATE') {
        room.players    = data.players;
        room.lateJoiners = data.lateJoiners || room.lateJoiners;
        room.scores     = data.scores || room.scores;
        if (!room.lateJoiners.includes(data.name)) room.lateJoiners.push(data.name);
        if (typeof updateLobbyUI === 'function') updateLobbyUI();
        showToast(`${data.name} joined the game!`);
        if (typeof Vibrate !== 'undefined' && Vibrate.tap) Vibrate.tap();
    }
}

// ── NETWORK STATUS HANDLING (connection lifecycle, not game messages) ───────
function handleNetworkStatus(status, detail) {
    if (status === 'player-disconnected' && net.role === 'host') {
        // Connection dropped. The player keeps their seat, score and round state during
        // the grace period (networking.js); everyone just gets told.
        const name = detail && detail.name;
        if (name && room.players.includes(name)) {
            if (typeof Blackjack !== 'undefined') Blackjack.onPlayerDisconnected(name);
            if (typeof Roulette !== 'undefined') Roulette.onPlayerDisconnected(name);
            broadcastToAll({ type: 'PLAYER_STATUS', name, status: 'disconnected' });
        }
    } else if (status === 'player-left' && net.role === 'host') {
        // Grace period expired (or the player left on purpose). Only now is the player
        // pruned from the roster.
        const name = detail && detail.name;
        if (name && room.players.includes(name)) {
            if (typeof Blackjack !== 'undefined') Blackjack.onPlayerLeft(name);
            if (typeof Roulette !== 'undefined') Roulette.onPlayerLeft(name);
            room.players = room.players.filter(p => p !== name);
            delete room.scores[name];
            if (typeof Openbox !== 'undefined') Openbox.onPlayerLeft(name);
            if (typeof SocialModes !== 'undefined') SocialModes.onPlayerLeft(name);
            if (typeof CoinMode !== 'undefined') CoinMode.onPlayerLeft(name);
            broadcastToAll({
                type: 'SYNC_LOBBY',
                players: room.players,
                category: room.currentCategory,
                gameMode: room.gameMode,
                coinCategory: room.coinCategory,
                coinModeConfig: room.coinModeConfig,
                casinoCategory: room.casinoCategory,
                rouletteRepaymentEnabled: room.rouletteRepaymentEnabled,
                gamblingEnabled: room.gamblingEnabled,
                playedQuestions: room.playedQuestions,
                openboxConfig: room.openboxConfig,
                timeLimit: room.timeLimit,
                voteTimeLimit: room.voteTimeLimit,
                maxRounds: room.maxRounds,
                roundCount: room.roundCount,
                scores: room.scores,
                lateJoiners: room.lateJoiners
            });
            if (typeof updateLobbyUI === 'function') updateLobbyUI();
            showToast(`${name} left the game`);
        }
    } else if (status === 'disconnected' && net.role === 'client') {
        showToast('Connection lost. Reconnecting...');
    } else if (status === 'connected' && net.role === 'client') {
        showToast(detail && detail.rejoined === false
            ? 'You were removed while offline - rejoined as a new player'
            : 'Reconnected!');
    } else if (status === 'replaced' && net.role === 'client') {
        leaveRoom();
        alert("You joined this room from another tab or device, so this session was closed.");
    } else if (status === 'reconnect-failed' && net.role === 'client') {
        showToast('Could not reconnect. Please rejoin the room.');
        if (room.gameMode === 'openbox' && typeof Openbox !== 'undefined') Openbox.hostDisconnected();
    }
}

// Register with networking.js. This dispatcher routes COIN_* messages to
// CoinMode.handleNetwork and everything else to the local handleData above.
// NOTE: coinMode.js also tries to wrap window.handleData at load time to do
// this same routing, but script order (coinMode.js loads before game.js
// defines `handleData`) means that wrapper gets silently overwritten by this
// file's top-level `function handleData` declaration - so that interceptor
// never actually runs. Doing the routing here instead makes it work
// regardless of load order and is the single place messages are dispatched.
function _routeNetworkMessage(data, connection) {
    if (data && data.type && data.type.startsWith('COIN_') && typeof CoinMode !== 'undefined') {
        if (data.type === 'COIN_START_ROUND' && typeof Blackjack !== 'undefined') Blackjack.reset();
        CoinMode.handleNetwork(data, connection);
    } else {
        handleData(data, connection);
    }
}

function _wireNetworkCallbacks() {
    if (typeof onNetworkData === 'function') {
        onNetworkData(_routeNetworkMessage);
    }
    if (typeof onNetworkStatus === 'function') {
        onNetworkStatus(handleNetworkStatus);
    }
}

if (typeof onNetworkData === 'function') {
    _wireNetworkCallbacks();
} else {
    document.addEventListener('DOMContentLoaded', _wireNetworkCallbacks);
}

// ── REJOIN SNAPSHOT (host -> a recognised returning player) ───────────────────
// Phase is derived from what the host is actually showing/doing; classic mode only.
function buildRejoinSync(label) {
    const phase = room.phase || 'lobby';
    const hasSubmitted = room.cards.some(card => card.creator === label);
    let cards = [];
    if (phase === 'writing') {
        if (label !== room.currentSubject && hasSubmitted) cards = getSharedCardState(room.cards);
    } else if (phase === 'communityVoting' && room.voteEligible.includes(label) && label !== room.currentSubject) {
        cards = room.cards.map(card => ({ ...card, revealed: true, revealedAt: null }));
    } else if (phase === 'subjectPick' &&
        (label === room.currentSubject || room.activeWriters.includes(label))) {
        cards = room.cards.map(card => ({ ...card, revealed: true, revealedAt: null }));
    } else if (['results', 'gameover'].includes(phase)) {
        cards = room.cards;
    }
    return {
        type: 'REJOIN_SYNC',
        phase,
        label,
        players: room.players,
        subject: room.currentSubject,
        prompt: room.currentPrompt,
        category: room.currentCategory,
        gameMode: room.gameMode,
        casinoCategory: room.casinoCategory,
        rouletteRepaymentEnabled: room.rouletteRepaymentEnabled,
        gamblingEnabled: room.gamblingEnabled,
        gamblingDone: room.gamblingDone.includes(label),
        gamblingOutcome: Gambling.getBonuses(label) && Gambling.getBonuses(label).lastOutcome,
        playedQuestions: room.playedQuestions,
        maxRounds: room.maxRounds,
        roundCount: room.roundCount,
        scores: room.scores,
        lateJoiners: room.lateJoiners,
        cards,
        hasSubmitted,
        hasVoted: room.communityVotes[label] !== undefined,
        votedCardIndex: Number.isInteger(room.communityVotes[label]) ? room.communityVotes[label] : null,
        gambling: Gambling.getBonuses(label) ? {
            spinsRemaining: Gambling.getBonuses(label).spinsRemaining,
            lastReward: Gambling.getBonuses(label).lastReward,
            storedTime: Gambling.getBonuses(label).storedTime,
            luckyVote: Gambling.getBonuses(label).luckyVote,
            doublePoints: Gambling.getBonuses(label).doublePoints,
            extraSpinAwarded: Gambling.getBonuses(label).extraSpinAwarded,
            spinWaitMs: Math.max(0, Gambling.getBonuses(label).readyAt - Date.now()),
            round: room.roundCount,
            subject: room.currentSubject
        } : null,
        cardCount: room.cards.length,
        writerTimeRemaining: room.writerTimes[label],
        totalWriters: room.activeWriters.length
    };
}

// Client: put a returning writer/subject back on the right screen for the round in
// progress, WITHOUT the round-start reset (which would wipe their typed answer) when
// they are already in this round. Submission state comes from the host's truth.
function restoreWritingScreen(sameRound, hasSubmitted, cardCount, totalWriters) {
    if (net.myName === room.currentSubject) {
        if (!$('scrSubjectLounge').classList.contains('active')) {
            $('subjectPromptBox').style.display = '';
            $('subjectPromptLabel').innerText = room.currentPrompt;
            showScreen('scrSubjectLounge');
        }
        $('submissionTrackLabel').innerText = `${cardCount} of ${totalWriters} cards locked in...`;
    } else {
        if (!sameRound) {
            $('writerInput').value   = "";
            $('charCount').innerText = "0 / 120 words";
        }
        $('writerCategoryLabel').innerText = room.currentCategory.toUpperCase();
        $('activePromptLabel').innerText   = room.currentPrompt;
        if (!$('scrWriterInput').classList.contains('active')) showScreen('scrWriterInput');
        // Host is the source of truth: if a submit was lost in the outage this re-enables the button.
        $('lockInBtn').disabled  = hasSubmitted;
        $('lockInBtn').innerText = hasSubmitted ? "Locked" : "Lock In Card";
    }
}

// ── ROUND FLOW ─────────────────────────────────────────────────────────────────
function broadcastStartRound() {
    if (net.role !== 'host') return;
    if (room.gameMode === 'openbox') {
        Openbox.beginGame();
        return;
    }
    if (typeof SocialModes !== 'undefined' && SocialModes.isMode(room.gameMode)) {
        SocialModes.startRound();
        return;
    }
    if (room.gameMode === 'coin') {
        CoinMode.startRound();
        return;
    }

    const minimumPlayers = room.gameMode === 'casino'
        ? ['slots', 'roulette'].includes(room.casinoCategory) ? 1 : 2
        : 3;
    if (room.players.length < minimumPlayers) {
        alert(`Need at least ${minimumPlayers} players!`);
        return;
    }

    if (room.gameMode === 'casino') {
        if (room.casinoCategory === 'blackjack') {
            Blackjack.openTable();
        } else if (room.casinoCategory === 'roulette') {
            const message = { type: 'ROULETTE_OPEN' };
            handleData(message, null);
            broadcastToAll(message);
        } else {
            const message = { type: 'CASINO_SLOT_OPEN' };
            handleData(message, null);
            broadcastToAll(message);
        }
        return;
    }

    room.subjectCounts = room.subjectCounts || {};

    const initialPool = QUESTIONS[room.currentCategory] || QUESTIONS.Spicy;
    if (!initialPool || initialPool.length === 0) {
        alert("Questions are still loading from the server! Give it a second or refresh the page.");
        return;
    }

    room.lateJoiners = [];

    if (room.maxRounds !== 'unlimited' && room.roundCount >= room.maxRounds) {
        broadcastToAll({ type: 'GAME_OVER', scores: room.scores, lateJoiners: room.lateJoiners });
        return;
    }
    
    const pool = QUESTIONS[room.currentCategory] || QUESTIONS.Spicy;
    const eligiblePool = pool.filter(q => getPromptSubjectSlots(q) <= room.players.length);
    let unusedQuestions = eligiblePool.filter(q => !room.playedQuestions.includes(q));

    if (unusedQuestions.length === 0) {
        if (eligiblePool.length === 0) {
            broadcastToAll({ type: 'GAME_OVER', scores: room.scores, lateJoiners: room.lateJoiners });
            return;
        }
        // Every prompt has been played: reshuffle the deck so the game never runs dry.
        // The last prompt stays "played" so it can't repeat back-to-back.
        const lastQuestion = room.playedQuestions[room.playedQuestions.length - 1];
        room.playedQuestions = lastQuestion ? [lastQuestion] : [];
        unusedQuestions = eligiblePool.filter(q => !room.playedQuestions.includes(q));
        if (unusedQuestions.length === 0) unusedQuestions = eligiblePool.slice();
    }

    room.subjectCounts = room.subjectCounts || {};
    const subject = selectFairSubject(room.players, room.subjectCounts, room.currentSubject);
    if (!subject) return;

    const raw      = unusedQuestions[Math.floor(Math.random() * unusedQuestions.length)];
    const extraSubjects = pickExtraSubjects(room.players, subject, getPromptSubjectSlots(raw) - 1);
    const prompt   = buildSubjectPrompt(raw, subject, extraSubjects);

    room.roundCount++;
    room.activeWriters = room.players.filter(p => p !== subject && !p.startsWith('bot_late'));

    room.players.forEach(p => {
        if (!(p in room.scores)) room.scores[p] = 0;
    });
    
    broadcastToAll({
        type: 'START_ROUND',
        subject,
        extraSubjects,
        prompt,
        category: room.currentCategory,
        rawQuestion: raw,
        roundCount: room.roundCount,
        lateJoiners: room.lateJoiners,
        gamblingEnabled: room.gamblingEnabled
    });
}

function showRoundGameplayScreen() {
    if (net.myName === room.currentSubject) {
        $('subjectPromptBox').style.display = '';
        $('subjectPromptLabel').innerText = room.currentPrompt;
        $('submissionTrackLabel').innerText = '0 cards locked in...';
        showScreen('scrSubjectLounge');
    } else {
        $('writerCategoryLabel').innerText = room.currentCategory.toUpperCase();
        $('activePromptLabel').innerText = room.currentPrompt;
        showScreen('scrWriterInput');
    }
}

function runBotGamble(player) {
    if (net.role !== 'host' || !room.gamblingEnabled || !room.roundActive ||
        !room.activeWriters.includes(player)) return;

    const resolveSpin = () => {
        if (!room.roundActive || room.gamblingDone.includes(player)) return;
        const state = Gambling.getBonuses(player);
        if (!state) {
            console.error(`Missing gambling state for bot ${player}.`);
            finishBotGamble(player);
            return;
        }
        const outcome = Gambling.roll(player);
        if (!outcome) {
            const retryDelay = Math.max(0, state.readyAt - Date.now());
            if (retryDelay > 0) {
                setTimeout(resolveSpin, retryDelay);
            } else {
                console.error(`Could not resolve a slot spin for bot ${player}.`);
                finishBotGamble(player);
            }
            return;
        }

        const spinDelay = (Number(outcome.animationMs) || Gambling.SPIN_DURATION_MS) +
            Gambling.RESULT_HOLD_MS;
        setTimeout(() => {
            if (!room.roundActive || room.gamblingDone.includes(player)) return;
            const currentState = Gambling.getBonuses(player);
            if (currentState && currentState.spinsRemaining > 0) resolveSpin();
            else finishBotGamble(player);
        }, spinDelay);
    };

    resolveSpin();
}

function finishBotGamble(player) {
    if (net.role !== 'host' || !room.roundActive || room.gamblingDone.includes(player)) return;
    room.gamblingDone.push(player);
    if (!room.writersReady.includes(player)) room.writersReady.push(player);
    sendToPlayer(player, { type: 'TIMER_TICK', t: room.writerTimes[player] });
}

function startRoundExecution() {
    $('lockInBtn').disabled  = false;
    $('lockInBtn').innerText = "Lock In Card";
    $('writerInput').value   = "";
    $('charCount').innerText = "0 / 120 words";

    if (net.role === 'host') {
        clearInterval(roundTimerInterval);
        roundTimerInterval = null;
        room.writerTimes = {};
        room.gamblingDeadlines = {};
        room.writersReady = room.gamblingEnabled ? [] : room.activeWriters.slice();
        room.activeWriters.forEach(player => {
            room.writerTimes[player] = room.timeLimit;
            if (room.gamblingEnabled) room.gamblingDeadlines[player] = Date.now() + 60000;
        });
        roundTimerInterval = setInterval(() => {
            if (!room.roundActive) {
                clearInterval(roundTimerInterval);
                roundTimerInterval = null;
                return;
            }
            room.activeWriters.forEach(player => {
                if (!room.roundActive || room.cards.some(card => card.creator === player)) return;
                if (!room.writersReady.includes(player)) {
                    if (room.gamblingEnabled &&
                        Number(room.gamblingDeadlines[player]) > 0 &&
                        Date.now() >= room.gamblingDeadlines[player]) {
                        const state = Gambling.getBonuses(player);
                        if (state) state.spinsRemaining = 0;
                        if (!room.gamblingDone.includes(player)) room.gamblingDone.push(player);
                        room.writersReady.push(player);
                        sendToPlayer(player, {
                            type: 'GAMBLE_DONE_ACK',
                            skipped: true,
                            spinsRemaining: 0,
                            storedTime: state ? state.storedTime : 0
                        });
                        sendToPlayer(player, { type: 'TIMER_TICK', t: room.writerTimes[player] });
                    }
                    return;
                }
                const remaining = Math.max(0, (Number(room.writerTimes[player]) || 0) - 1);
                room.writerTimes[player] = remaining;
                sendToPlayer(player, { type: 'TIMER_TICK', t: remaining });
                if (remaining === 0) {
                    handleData({ type: 'SUBMIT_CARD', text: '', creator: player, timedOut: true }, null);
                }
            });
        }, 1000);

        if (typeof Bots !== 'undefined') {
            if (room.gamblingEnabled) {
                room.activeWriters.filter(player => Bots.isBot(player)).forEach(player => {
                    runBotGamble(player);
                });
            }
            Bots.scheduleClassicAnswers(
                room.players,
                room.currentSubject,
                () => room.roundActive,
                player => room.cards.some(card => card.creator === player),
                payload => handleData(payload, null)
            );
        }
    }

    if (room.gamblingEnabled && net.myName !== room.currentSubject &&
        !room.lateJoiners.includes(net.myName)) {
        Gambling.beginRound();
    } else {
        if (net.role === 'host') room.activeWriters.forEach(player => {
            sendToPlayer(player, { type: 'TIMER_TICK', t: room.timeLimit });
        });
        showRoundGameplayScreen();
    }
    Gambling.render();
}

function submitWriterCard() {
    if (net.myName === room.currentSubject || !room.roundActive) return;
    if (room.gamblingEnabled && !room.gamblingDone.includes(net.myName)) return;
    const txt = $('writerInput').value.trim();
    if (!txt) return;

    if (typeof Vibrate !== 'undefined' && Vibrate.click) Vibrate.click();
    Sound.play(520, 'triangle', 0.1);
    $('lockInBtn').disabled  = true;
    $('lockInBtn').innerText = "Locked";

    const payload = { type: 'SUBMIT_CARD', text: txt, creator: net.myName };
    if (net.role === 'host') handleData(payload, null);
    else {
        upsertRoundCard({ text: txt, creator: net.myName, revealed: false, selected: false });
        net.conn.send(payload);
    }
    renderRevealStage();
}

// ── REVEAL STAGE ───────────────────────────────────────────────────────────────
function updateRevealInstructions() {
    const selectedCard = room.cards.find(card => card.subjectFavorite || card.selected);
    if (room.phase === 'results' && selectedCard) {
        $('revealInstructions').innerText = `${room.currentSubject} chose ${selectedCard.creator}'s card. Blue cards are community favourites.`;
    } else if (room.phase === 'communityVoting') {
        const hasLuckyVote = Gambling.getBonuses(net.myName) &&
            Gambling.getBonuses(net.myName).luckyVote;
        $('revealInstructions').innerText = hasLuckyVote
            ? 'Tap DRAW to advance or READ to go back. Hold a card to vote. Lucky Vote: +1 point.'
            : 'Tap DRAW to advance or READ to go back. Hold a card to vote.';
    } else if (room.phase === 'subjectPick' && net.myName === room.currentSubject) {
        $('revealInstructions').innerText = 'Tap DRAW to advance or READ to go back. Hold your favourite card to select it.';
    } else if (room.phase === 'subjectPick') {
        $('revealInstructions').innerText = `${room.currentSubject} is choosing a card.`;
    } else if (room.phase === 'writing') {
        $('revealInstructions').innerText = 'Cards appear after you submit your own card.';
    } else {
        $('revealInstructions').innerText = 'Tap DRAW to advance or READ to go back.';
    }
}

function renderRevealStage() {
    if (window.hostWaitInterval) {
        clearInterval(window.hostWaitInterval);
        window.hostWaitInterval = null;
    }

    $('revealPromptLabel').innerText = room.currentPrompt;
    
    const pool = QUESTIONS[room.currentCategory] || QUESTIONS.Spicy;
    const outOfPrompts = pool.length === 0; // prompts are recycled, so only an empty deck ends the game
    const roundLimitReached = (room.maxRounds !== 'unlimited') && (room.roundCount >= room.maxRounds);
    const isMeSubject = (net.myName === room.currentSubject);
    const isHost = (net.role === 'host');
    const gameOver = outOfPrompts || roundLimitReached;

    let nextBtn = $('nextRoundBtn');
    const returnLobbyBtn = $('returnLobbyBtn');
    if (returnLobbyBtn) returnLobbyBtn.style.display = 'none';

    if (room.phase === 'writing' || room.phase === 'communityVoting' || room.phase === 'subjectPick') {
        nextBtn.style.display = "none";
    } else if (room.phase === 'results' && gameOver) {
        if (isHost) {
            nextBtn.style.display = "block";
            nextBtn.disabled = false;
            nextBtn.innerText = roundLimitReached
                ? `End Game (Round ${room.roundCount}/${room.maxRounds})`
                : "End Game (No Prompts Left)";
            nextBtn.onclick = () => {
                if (typeof Vibrate !== 'undefined' && Vibrate.click) Vibrate.click();
                broadcastToAll({ type: 'GAME_OVER', scores: room.scores, lateJoiners: room.lateJoiners });
            };
        } else {
            nextBtn.style.display = "none";
        }
    } else if (gameOver) {
        if (isHost) {
            nextBtn.style.display = "block";
            nextBtn.disabled = false;
            nextBtn.innerText = roundLimitReached
                ? `End Game (Round ${room.roundCount}/${room.maxRounds})`
                : "End Game (No Prompts Left)";
            nextBtn.onclick = () => {
                if (typeof Vibrate !== 'undefined' && Vibrate.click) Vibrate.click();
                broadcastToAll({ type: 'GAME_OVER', scores: room.scores, lateJoiners: room.lateJoiners });
            };
        } else {
            nextBtn.style.display = "none";
        }
    } else {
        updateNextRoundButtonState();
    }

    if (room.phase === 'gameover' && isHost && returnLobbyBtn) {
        returnLobbyBtn.style.display = 'block';
        returnLobbyBtn.onclick = () => returnToLobby();
    }
    updateRevealInstructions();

    const container = $('cardsWrapper');

    const localVoteIndex = room.communityVotes[net.myName];
    const cardsForDisplay = room.cards.map((card, index) => ({
        ...card,
        myCommunityVote: Number.isInteger(localVoteIndex) && localVoteIndex === index
    }));
    CardSystem.init(container, cardsForDisplay, {
        navigationKey: JSON.stringify([room.id, room.roundCount, room.phase]),
        isFinalPresentation: room.phase === 'results',
        isMeSubject: isMeSubject && room.phase === 'subjectPick',
        canSelect: (card) => room.phase === 'subjectPick'
            ? isMeSubject && !card.timedOut
            : room.phase === 'communityVoting' &&
                room.voteEligible.includes(net.myName) &&
                room.communityVotes[net.myName] === undefined &&
                !card.timedOut &&
                card.creator !== net.myName,
        screenTransitionTime: screenTransitionChangeTime,
        onFlip: (idx) => {
            room.cards[idx].revealed = true;
            room.cards[idx].revealedAt = Date.now();
            syncRevealCard(idx);
        },
        onUnflip: (idx) => {
            room.cards[idx].revealed = false;
            room.cards[idx].revealedAt = null;
            syncRevealCard(idx);
        },
        onSelect: (idx) => {
            if (room.phase === 'communityVoting') {
                const payload = { type: 'COMMUNITY_VOTE', index: idx };
                if (net.role === 'host') {
                    handleData({ ...payload, voter: net.myName }, null);
                    updateMyCommunityVoteMarker(idx);
                } else if (net.conn && net.conn.open) {
                    room.communityVotes[net.myName] = idx;
                    updateMyCommunityVoteMarker(idx);
                    updateRevealInstructions();
                    try {
                        net.conn.send(payload);
                    } catch (error) {
                        delete room.communityVotes[net.myName];
                        updateMyCommunityVoteMarker(null);
                        updateRevealInstructions();
                        console.error('Could not send community vote to the host.', error);
                        showToast('Could not send your vote. Please try again.');
                    }
                } else {
                    showToast('Waiting for the host connection');
                }
                return;
            }
            const payload = { type: 'SELECT_CARD', index: idx };
            if (net.role === 'host') handleData(payload, null);
            else if (net.conn && net.conn.open) net.conn.send(payload);
        }
    });

    showScreen('scrRevealStage');
    Gambling.render();

    if (room.phase === 'subjectPick' && net.role === 'host' && Bots.isBot(room.currentSubject)) {
        let currentFlipIdx = 0;
        let botWinnerChosen = false;
        function autoProcessBotSubject() {
            if (!$('scrRevealStage').classList.contains('active')) return;
            
            if (currentFlipIdx < room.cards.length) {
                if (CardSystem.cards[currentFlipIdx] && !CardSystem.cards[currentFlipIdx].drawn) {
                    CardSystem.drawNextCard();
                }
                currentFlipIdx++;
                setTimeout(autoProcessBotSubject, 1500);
            } else {
                const checkUnselected = room.cards.every(c => !c.selected);
                const eligibleCards = room.cards
                    .map((card, index) => ({ card, index }))
                    .filter(entry => !entry.card.timedOut);
                if (checkUnselected && eligibleCards.length > 0 && !botWinnerChosen) {
                    botWinnerChosen = true;
                    const winningIdx = eligibleCards[Math.floor(Math.random() * eligibleCards.length)].index;
                    room.cards.forEach((c, i) => c.selected = (i === winningIdx));
                    CardSystem.render();
                    const selection = { type: 'SELECT_CARD', index: winningIdx };
                    handleData(selection, null);
                }
            }
        }
        setTimeout(autoProcessBotSubject, 2000);
    }
}

function syncRevealCard(idx) {
    if (window.CardSystem) {
        const localVoteIndex = room.communityVotes[net.myName];
        CardSystem.syncCard(idx, {
            ...room.cards[idx],
            myCommunityVote: Number.isInteger(localVoteIndex) && localVoteIndex === idx
        });
    }
}

function updateMyCommunityVoteMarker(votedIndex) {
    if (!window.CardSystem || !Array.isArray(CardSystem.cards)) return;
    CardSystem.cards.forEach((card, index) => {
        card.myCommunityVote = Number.isInteger(votedIndex) && votedIndex === index;
        CardSystem.updateCard(index);
    });
}

// ── GAME OVER / SCOREBOARD ────────────────────────────────────────────────────
function executeGameOverUI() {
    clearInterval(roundTimerInterval);
    room.roundActive = false;
    room.phase = 'gameover';
    $('returnLobbyBtn').style.display = 'none';

    if (room.gameMode === 'coin') {
        $('revealPromptLabel').innerText = 'Spotlight Complete';
        $('revealInstructions').innerText = 'That was the final round. No points or winner board in Spotlight.';
        $('cardsWrapper').innerHTML = '';
        $('nextRoundBtn').style.display = 'none';
        if (net.role === 'host') {
            $('returnLobbyBtn').style.display = 'block';
            $('returnLobbyBtn').onclick = () => returnToLobby();
        }
        showScreen('scrRevealStage');
        return;
    }

    $('revealPromptLabel').innerText  = `Game Over - ${room.roundCount} Round${room.roundCount !== 1 ? 's' : ''} Played`;
    $('revealInstructions').innerText = "Final Results";

    const humanPlayers = room.players.filter(p => !p.startsWith('bot'));
    const sorted = [...humanPlayers].sort((a, b) => (room.scores[b] || 0) - (room.scores[a] || 0));

    const svg1st = `<svg viewBox="0 0 962.689 962.689" fill="currentColor" width="28" height="28"><path d="M254.233,833.65l115.735,129.039l111.377-275.766l111.377,275.766L708.457,833.65l172.888,12.469L734.478,482.484 c35.706-51.094,54.944-111.771,54.944-175.408c0-82.023-31.941-159.138-89.941-217.137C641.481,31.941,564.368,0,482.345,0 S323.208,31.941,265.209,89.94c-58,57.999-89.941,135.113-89.941,217.137c0,62.88,18.792,122.864,53.685,173.573L81.345,846.119 L254.233,833.65z M482.345,68c63.86,0,123.896,24.868,169.053,70.024c45.156,45.155,70.024,105.193,70.024,169.053 c0,33.158-6.72,65.28-19.489,94.829c-10.885,25.191-26.171,48.508-45.473,68.99c-1.661,1.764-3.342,3.513-5.063,5.232 c-30.952,30.954-68.897,52.37-110.272,62.782c-14.146,3.561-28.693,5.82-43.498,6.748c-5.067,0.316-10.16,0.494-15.282,0.494 c-5.779,0-11.526-0.209-17.234-0.613c-14.914-1.057-29.555-3.488-43.784-7.217c-40.504-10.615-77.643-31.801-108.035-62.194 c-2.206-2.205-4.349-4.457-6.457-6.731c-19.25-20.774-34.424-44.396-45.108-69.894c-12.103-28.885-18.459-60.167-18.459-92.428 c0-63.859,24.868-123.897,70.024-169.053C358.447,92.868,418.484,68,482.345,68z M777.445,770.449l-97.351-7.021l-65.168,72.66 l-90.778-224.762c59.204-8.01,114.369-32.984,159.727-72.555L777.445,770.449z M279.341,537.469 c45.152,39.895,100.174,65.229,159.303,73.602l-90.881,225.02l-65.168-72.66l-97.351,7.02L279.341,537.469z"></path><polygon points="464.764,260.005 464.764,437.148 464.764,450.542 464.764,459.668 520.521,459.668 532.764,459.668 532.764,423.078 532.764,132.962 375.254,237.944 412.968,294.528"></polygon></svg>`;
    const svg2nd = `<svg viewBox="0 0 64 64" fill="currentColor" width="28" height="28"><path d="M44.656 26.519v-8.698c0-.364-.199-.67-.48-.86L54 2H35.164L32 6.746L28.836 2H10l9.822 14.96c-.281.19-.48.497-.48.861v8.698C14.861 30.187 12 35.758 12 42c0 11.045 8.955 20 20 20c.682 0 1.354-.035 2.018-.102C44.115 60.887 52 52.365 52 42c0-6.242-2.863-11.813-7.344-15.481M40.826 3h6.328l-8.826 13.239l-3.164-4.746L40.826 3m.666 17.985l.973-1.458c.053.125.082.261.082.404v4.219a.99.99 0 0 1-.297.7C39.25 23.052 35.752 22 32 22a19.87 19.87 0 0 0-10.252 2.851a1 1 0 0 1-.297-.701v-4.219c0-.143.031-.28.082-.404l.973 1.459h18.986zM16.846 3h6.328l11.324 16.985H28.17L16.846 3M32 59c-9.389 0-17-7.611-17-17c0-9.388 7.611-17 17-17c9.387 0 17 7.612 17 17c0 9.389-7.613 17-17 17"></path><path d="M32.236 26.546c-8.666 0-15.691 7.036-15.691 15.718c0 2.59.637 5.025 1.744 7.178a17.44 17.44 0 0 1-.871-5.432c0-9.203 7.109-16.725 16.127-17.397a15.711 15.711 0 0 0-1.309-.067"></path><path d="M38.533 55.139a17.733 17.733 0 0 1-4.988 2.316a15.905 15.905 0 0 0 6.918-2.578c7.203-4.842 9.158-14.5 4.367-21.576c-.244-.36-.508-.698-.777-1.031c4.427 7.736 2.117 17.736-5.52 22.869"></path><path d="M38.448 49.207h-9.104v-2.275a3.036 3.036 0 0 1 3.034-3.035a6.067 6.067 0 0 0 6.069-6.068c0-2.957-1.5-6.828-6.827-6.828c-3.549 0-6.069 2.695-6.069 6.828h3.793c0-1.561 1.177-3.002 2.702-3.002c1.816 0 2.608 1.195 2.608 2.244a3.034 3.034 0 0 1-3.034 3.033a6.069 6.069 0 0 0-6.069 6.07V53h12.896v-3.793z"></path></svg>`;
    const svg3rd = `<svg viewBox="0 0 64 64" fill="currentColor" width="28" height="28"><path d="M44.656 26.521v-8.697a1.04 1.04 0 0 0-.48-.861L54 2H35.164L32 6.747L28.836 2H10l9.822 14.961a1.04 1.04 0 0 0-.48.861v8.697C14.861 30.188 12 35.759 12 42.001C12 53.046 20.955 62 32 62c.682 0 1.354-.035 2.018-.102C44.115 60.888 52 52.366 52 42.001c0-6.242-2.863-11.813-7.344-15.48M40.826 3h6.328l-8.826 13.24l-3.164-4.746L40.826 3m.666 17.987l.973-1.459c.053.125.082.26.082.404v4.219a.984.984 0 0 1-.297.699C39.25 23.053 35.752 22 32 22a19.861 19.861 0 0 0-10.252 2.852a1.002 1.002 0 0 1-.297-.701v-4.219c0-.145.031-.281.082-.404l.973 1.459h18.986M16.846 3h6.328l11.324 16.987H28.17L16.846 3M32 59.001c-9.389 0-17-7.611-17-17s7.611-17 17-17c9.387 0 17 7.611 17 17s-7.613 17-17 17"></path><path d="M32.236 26.548c-8.666 0-15.691 7.037-15.691 15.717c0 2.59.637 5.025 1.744 7.18a17.461 17.461 0 0 1-.871-5.434c0-9.203 7.109-16.725 16.127-17.396a15.667 15.667 0 0 0-1.309-.067"></path><path d="M38.533 55.14a17.623 17.623 0 0 1-4.988 2.316a15.855 15.855 0 0 0 6.918-2.578c7.203-4.842 9.158-14.5 4.369-21.576a16.633 16.633 0 0 0-.777-1.031c4.425 7.736 2.113 17.736-5.522 22.869"></path><path d="M38.875 46.169c0-1.305-.355-2.416-1.065-3.337c-.711-.921-1.659-1.514-2.845-1.778c1.985-1.127 2.979-2.636 2.979-4.526c0-1.333-.485-2.526-1.454-3.585c-1.176-1.295-2.739-1.94-4.687-1.94c-1.139 0-2.167.223-3.084.669c-.919.445-1.634 1.058-2.146 1.837c-.513.778-.896 1.819-1.15 3.123l3.655.646c.104-.941.396-1.655.876-2.146a2.34 2.34 0 0 1 1.736-.734c.687 0 1.238.216 1.652.647c.414.43.621 1.008.621 1.733c0 .853-.283 1.536-.848 2.05c-.564.515-1.384.758-2.457.729l-.438 3.365c.706-.206 1.313-.309 1.822-.309c.771 0 1.425.303 1.962.911c.537.606.806 1.43.806 2.468c0 1.099-.28 1.97-.841 2.617c-.561.646-1.25.97-2.068.97c-.763 0-1.412-.271-1.948-.809s-.865-1.318-.988-2.338l-3.84.486c.198 1.812.913 3.278 2.146 4.401c1.233 1.121 2.786 1.683 4.659 1.683c1.976 0 3.627-.667 4.955-1.999c1.327-1.332 1.99-2.943 1.99-4.834"></path></svg>`;
    const medals = [svg1st, svg2nd, svg3rd];

    const container = $('cardsWrapper');
    container.innerHTML = "";

    const board = document.createElement('div');
    board.className = 'scoreboard';

    const title = document.createElement('div');
    title.className = 'scoreboard-title';
    title.innerHTML = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21l8 0" /><path d="M12 17l0 4" /><path d="M7 4l10 0" /><path d="M17 4v8a5 5 0 0 1 -10 0v-8" /><path d="M3 9a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" /><path d="M17 9a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" /></svg> Final Scores`;
    board.appendChild(title);

    sorted.forEach((name, rank) => {
        const pts   = room.scores[name] || 0;
        const isMe  = name === net.myName;
        const isLate = room.lateJoiners.includes(name);

        const row = document.createElement('div');
        row.className = 'scoreboard-row' + (isMe ? ' scoreboard-row--me' : '');

        const left = document.createElement('div');
        left.className = 'scoreboard-left';

        const medal = document.createElement('span');
        medal.className = 'scoreboard-medal';
        medal.innerHTML = medals[rank] || `${rank + 1}.`;

        const nameEl = document.createElement('span');
        nameEl.className = 'scoreboard-name';
        nameEl.innerText = name + (isMe ? ' (you)' : '');

        if (isLate) {
            const badge = document.createElement('span');
            badge.className = 'late-badge';
            badge.innerText = 'late';
            nameEl.appendChild(badge);
        }

        left.appendChild(medal);
        left.appendChild(nameEl);

        const right = document.createElement('div');
        right.className = 'scoreboard-points';
        right.innerText = `${pts} pt${pts !== 1 ? 's' : ''}`;

        row.appendChild(left);
        row.appendChild(right);
        board.appendChild(row);
    });

    container.appendChild(board);

    if (net.role === 'host') {
        $('nextRoundBtn').style.display = "none";
        $('returnLobbyBtn').style.display = "block";
        $('returnLobbyBtn').onclick = () => {
            if (typeof Vibrate !== 'undefined' && Vibrate.click) Vibrate.click();
            returnToLobby();
        };
    } else {
        $('nextRoundBtn').style.display = "none";
        $('returnLobbyBtn').style.display = "none";
    }

    showScreen('scrRevealStage');
}