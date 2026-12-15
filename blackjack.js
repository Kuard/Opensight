// Host-authoritative, player-versus-player Blackjack played in the lobby.
const Blackjack = {
    state: {
        open: false,
        phase: 'waiting',
        participants: [],
        dealer: '',
        hands: {},
        stood: [],
        stoodCount: 0,
        deck: [],
        counts: {},
        results: []
    },
    myHand: [],
    myStanding: false,
    botTurnTimer: null,
    botTurnToken: 0,
    seatEls: new Map(),

    rankNames: ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'],
    suits: [
        { name: 'hearts', symbol: '♥', red: true },
        { name: 'diamonds', symbol: '♦', red: true },
        { name: 'clubs', symbol: '♣', red: false },
        { name: 'spades', symbol: '♠', red: false }
    ],

    scoreHand(hand) {
        let total = 0;
        let aces = 0;
        (hand || []).forEach(card => {
            if (card.rank === 'A') {
                total += 11;
                aces++;
            } else if (['K', 'Q', 'J'].includes(card.rank)) {
                total += 10;
            } else {
                total += Number(card.rank) || 0;
            }
        });
        while (total > 21 && aces > 0) {
            total -= 10;
            aces--;
        }
        return total;
    },

    isNatural(hand) {
        return hand.length === 2 && this.scoreHand(hand) === 21;
    },

    createDeck() {
        const deck = [];
        this.suits.forEach(suit => {
            this.rankNames.forEach((rank, index) => {
                deck.push({ rank, suit: suit.name, symbol: suit.symbol, red: suit.red, value: index + 1 });
            });
        });
        for (let index = deck.length - 1; index > 0; index--) {
            const swapIndex = Math.floor(Math.random() * (index + 1));
            [deck[index], deck[swapIndex]] = [deck[swapIndex], deck[index]];
        }
        return deck;
    },

    reset() {
        this.clearBotTurn();
        this.state = { open: false, phase: 'waiting', participants: [], dealer: '', hands: {}, stood: [], stoodCount: 0, deck: [], counts: {}, results: [] };
        this.myHand = [];
        this.myStanding = false;
        this.clearSeats();
        this.render();
    },

    clearBotTurn() {
        this.botTurnToken++;
        if (this.botTurnTimer) clearTimeout(this.botTurnTimer);
        this.botTurnTimer = null;
    },

    openTable() {
        if (room.phase !== 'lobby') return;
        if (net.role === 'host' && !this.state.open) {
            this.state.open = true;
            this.syncRoomBots();
            this.broadcastState();
        } else if (net.role === 'client' && !this.state.open) {
            this.state.open = true;
            this.render();
            this.sendRequest({ type: 'BLACKJACK_OPEN' });
        }
        showScreen('scrBlackjack');
    },

    exitTable() {
        if (this.state.participants.includes(net.myName)) this.sendRequest({ type: 'BLACKJACK_LEAVE' });
        showScreen('scrLobby');
    },

    addOrRemoveTestBot() {
        if (net.role !== 'host' || !this.state.open ||
            !['waiting', 'results'].includes(this.state.phase)) return;
        if (typeof addTestBots === 'function') addTestBots();
    },

    syncRoomBots() {
        if (net.role !== 'host' || !this.state.open ||
            !['waiting', 'results'].includes(this.state.phase)) return;
        const bots = room.players.filter(player => typeof Bots !== 'undefined' && Bots.isBot(player));
        const nextParticipants = this.state.participants.filter(player =>
            typeof Bots === 'undefined' || !Bots.isBot(player) || bots.includes(player));
        bots.forEach(bot => {
            if (!nextParticipants.includes(bot)) nextParticipants.push(bot);
        });
        const changed = nextParticipants.length !== this.state.participants.length ||
            nextParticipants.some((player, index) => player !== this.state.participants[index]);
        if (!changed) return;
        this.state.participants = nextParticipants;
        if (!this.state.dealer) this.state.dealer = this.nextDealer();
        this.broadcastState();
    },

    openRules() {
        document.getElementById('blackjackRulesModal').classList.add('active');
    },

    closeRules() {
        document.getElementById('blackjackRulesModal').classList.remove('active');
    },

    requestJoin() {
        if (room.phase !== 'lobby' || !['waiting', 'results'].includes(this.state.phase)) return;
        const type = this.state.participants.includes(net.myName) ? 'BLACKJACK_LEAVE' : 'BLACKJACK_JOIN';
        this.sendRequest({ type });
    },

    hit() {
        this.sendRequest({ type: 'BLACKJACK_ACTION', action: 'hit' });
    },

    stand() {
        this.sendRequest({ type: 'BLACKJACK_ACTION', action: 'stand' });
    },

    sendRequest(payload) {
        if (net.role === 'host') {
            handleData({ ...payload, player: net.myName }, null);
            return;
        }
        if (!net.conn || !net.conn.open) {
            showToast('Waiting for the host connection');
            return;
        }
        try {
            net.conn.send(payload);
        } catch (error) {
            console.error('Could not send the Blackjack action to the host.', error);
            showToast('Could not reach the host. Please try again.');
        }
    },

    start() {
        if (room.phase !== 'lobby' || !this.state.open ||
            !['waiting', 'results'].includes(this.state.phase) ||
            this.state.dealer !== net.myName || this.state.participants.length < 2) return;
        this.sendRequest({ type: 'BLACKJACK_START' });
    },

    endEarly() {
        if (this.state.phase !== 'playing' || this.state.dealer !== net.myName) return;
        this.sendRequest({ type: 'BLACKJACK_END' });
    },

    handleHostMessage(data, connection) {
        if (net.role !== 'host' || room.phase !== 'lobby') return;
        const player = connection ? connection._kickName : data.player;
        const isTestBot = !connection && typeof Bots !== 'undefined' &&
            Bots.isBot(player) && room.players.includes(player) &&
            this.state.participants.includes(player);
        if (!player || (!isTestBot && !room.players.includes(player)) ||
            (connection && connection._kickName !== player)) return;

        if (data.type === 'BLACKJACK_OPEN') {
            if (!connection) return;
            if (!this.state.open) this.state.open = true;
            this.broadcastState();
            return;
        }
        if (data.type === 'BLACKJACK_JOIN' && ['waiting', 'results'].includes(this.state.phase)) {
            this.state.open = true;
            if (!this.state.participants.includes(player)) {
                this.state.participants.push(player);
                if (!this.state.dealer &&
                    (typeof Bots === 'undefined' || !Bots.isBot(player))) this.state.dealer = player;
            }
            this.broadcastState();
            return;
        }
        if (!this.state.open) return;
        if (data.type === 'BLACKJACK_LEAVE' &&
            ['waiting', 'playing', 'results'].includes(this.state.phase) &&
            this.state.participants.includes(player)) {
            this.state.participants = this.state.participants.filter(name => name !== player);
            delete this.state.hands[player];
            this.state.stood = this.state.stood.filter(name => name !== player);
            if (player === this.state.dealer) this.state.dealer = this.nextDealer();
            if (this.state.phase === 'playing' && this.state.stood.length >= this.state.participants.length) {
                if (this.state.participants.length) this.finish();
                else {
                    this.state.phase = 'waiting';
                    this.state.hands = {};
                    this.state.deck = [];
                    this.state.results = [];
                    this.broadcastState();
                }
                return;
            }
            this.broadcastState();
            return;
        }
        if (data.type === 'BLACKJACK_START' && player === this.state.dealer &&
            ['waiting', 'results'].includes(this.state.phase) && this.state.participants.length >= 2) {
            this.clearBotTurn();
            this.state.phase = 'playing';
            this.state.deck = this.createDeck();
            this.state.hands = {};
            this.state.stood = [];
            this.state.stoodCount = 0;
            this.state.results = [];
            this.state.participants.forEach(name => { this.state.hands[name] = []; });
            for (let cardIndex = 0; cardIndex < 2; cardIndex++) {
                this.state.participants.forEach(name => {
                    this.state.hands[name].push(this.state.deck.pop());
                });
            }
            this.state.participants.forEach(name => {
                if (this.isNatural(this.state.hands[name])) this.state.stood.push(name);
            });
            this.broadcastState();
            if (this.state.stood.length === this.state.participants.length) this.finish();
            else this.scheduleBotTurn();
            return;
        }
        if (data.type === 'BLACKJACK_END' && player === this.state.dealer && this.state.phase === 'playing') {
            this.finish();
            return;
        }
        if (data.type !== 'BLACKJACK_ACTION' || this.state.phase !== 'playing' ||
            !this.state.participants.includes(player) || this.state.stood.includes(player)) return;

        if (data.action === 'stand') {
            this.state.stood.push(player);
        } else if (data.action === 'hit') {
            if (this.state.deck.length === 0) {
                this.state.stood.push(player);
            } else {
                this.state.hands[player].push(this.state.deck.pop());
                if (this.scoreHand(this.state.hands[player]) >= 21) this.state.stood.push(player);
            }
        } else {
            return;
        }

        if (this.state.stood.length >= this.state.participants.length) this.finish();
        else {
            this.broadcastState();
            this.scheduleBotTurn();
        }
    },

    nextDealer(excludedPlayer = '') {
        return this.state.participants.find(player =>
            player !== excludedPlayer &&
            (typeof Bots === 'undefined' || !Bots.isBot(player))) || '';
    },

    scheduleBotTurn() {
        this.clearBotTurn();
        if (net.role !== 'host' || this.state.phase !== 'playing' ||
            typeof Bots === 'undefined') return;
        const bot = this.state.participants.find(player =>
            Bots.isBot(player) && !this.state.stood.includes(player));
        if (!bot) return;
        const token = this.botTurnToken;
        this.botTurnTimer = setTimeout(() => {
            this.botTurnTimer = null;
            if (token !== this.botTurnToken || this.state.phase !== 'playing') return;
            const hand = this.state.hands[bot] || [];
            this.handleHostMessage({
                type: 'BLACKJACK_ACTION',
                action: this.scoreHand(hand) < 17 ? 'hit' : 'stand',
                player: bot
            }, null);
        }, 700);
    },

    finish() {
        if (net.role !== 'host' || this.state.phase !== 'playing') return;
        this.clearBotTurn();
        this.state.phase = 'results';
        const entries = this.state.participants.map(player => {
            const hand = this.state.hands[player] || [];
            const total = this.scoreHand(hand);
            return { player, cards: hand, total, natural: this.isNatural(hand), bust: total > 21 };
        });
        const active = entries.filter(entry => !entry.bust);
        const highest = Math.max(0, ...active.map(entry => entry.total));
        const naturals = active.filter(entry => entry.natural && entry.total === highest);
        const winningPlayers = naturals.length > 0
            ? naturals.map(entry => entry.player)
            : active.filter(entry => entry.total === highest).map(entry => entry.player);
        this.state.results = entries.map(entry => ({
            ...entry,
            winner: winningPlayers.includes(entry.player)
        }));
        this.broadcastState();
    },

    onPlayerDisconnected(player) {
        if (net.role !== 'host' || !this.state.participants.includes(player)) return;
        if (this.state.phase === 'waiting') {
            if (player === this.state.dealer) this.state.dealer = this.nextDealer(player);
            this.broadcastState();
        } else if (this.state.phase === 'playing' && !this.state.stood.includes(player)) {
            if (player === this.state.dealer) this.state.dealer = this.nextDealer(player);
            this.state.stood.push(player);
            if (this.state.stood.length >= this.state.participants.length) this.finish();
            else this.broadcastState();
        }
    },

    onPlayerLeft(player) {
        if (net.role !== 'host' || !this.state.participants.includes(player)) return;
        this.state.participants = this.state.participants.filter(name => name !== player);
        delete this.state.hands[player];
        this.state.stood = this.state.stood.filter(name => name !== player);
        if (player === this.state.dealer) this.state.dealer = this.nextDealer();
        if (this.state.phase === 'playing' && this.state.participants.length > 0 &&
            this.state.stood.length >= this.state.participants.length) {
            this.finish();
        } else if (this.state.phase === 'playing' && this.state.participants.length === 0) {
            this.state.phase = 'waiting';
            this.state.hands = {};
            this.state.deck = [];
            this.state.results = [];
            this.broadcastState();
        } else {
            this.broadcastState();
        }
    },

    cardCounts() {
        const counts = {};
        if (this.state.phase !== 'playing') return counts;
        this.state.participants.forEach(player => {
            counts[player] = (this.state.hands[player] || []).length;
        });
        return counts;
    },

    publicState() {
        return {
            open: this.state.open,
            phase: this.state.phase,
            participants: this.state.participants.slice(),
            dealer: this.state.dealer || this.nextDealer(),
            stoodCount: this.state.stood.length,
            counts: this.cardCounts(),
            results: this.state.phase === 'results' ? this.state.results : []
        };
    },

    privateHand(player) {
        return this.state.hands[player] || [];
    },

    sendPrivateHand(player) {
        if (this.state.phase !== 'playing' || !this.state.participants.includes(player)) return;
        sendToPlayer(player, {
            type: 'BLACKJACK_HAND',
            player,
            hand: this.privateHand(player),
            stood: this.state.stood.includes(player)
        });
    },

    sendStateTo(player) {
        if (net.role !== 'host') return;
        sendToPlayer(player, { type: 'BLACKJACK_SYNC', state: this.publicState() });
        this.sendPrivateHand(player);
    },

    broadcastState() {
        if (net.role !== 'host') return;
        broadcastToAll({ type: 'BLACKJACK_SYNC', state: this.publicState() });
        this.state.participants.forEach(player => this.sendPrivateHand(player));
        this.render();
    },

    receivePublicState(data) {
        const state = data && data.state;
        if (!state || !['waiting', 'playing', 'results'].includes(state.phase) ||
            !Array.isArray(state.participants)) return;
        const wasOpen = this.state.open;
        const isOpen = state.open === true;
        const phaseChanged = this.state.phase !== state.phase;
        this.state.open = isOpen;
        this.state.phase = state.phase;
        this.state.participants = state.participants.filter(name => typeof name === 'string');
        this.state.dealer = typeof state.dealer === 'string'
            ? state.dealer
            : this.nextDealer();
        this.state.stood = [];
        this.state.stoodCount = Number.isInteger(state.stoodCount) ? state.stoodCount : 0;
        this.state.hands = {};
        this.state.deck = [];
        this.state.counts = state.phase === 'playing' && state.counts && typeof state.counts === 'object'
            ? state.counts
            : {};
        this.state.results = state.phase === 'results' && Array.isArray(state.results)
            ? state.results
            : [];
        if (state.phase === 'waiting') {
            this.myHand = [];
            this.myStanding = false;
        } else if (state.phase === 'playing' && phaseChanged) {
            this.myHand = [];
            this.myStanding = false;
        }
        if (state.phase === 'results') {
            const ownResult = this.state.results.find(result => result.player === net.myName);
            this.myHand = ownResult && Array.isArray(ownResult.cards) ? ownResult.cards : [];
        }
        this.render();
        if (!wasOpen && isOpen && $('scrLobby').classList.contains('active')) {
            showScreen('scrBlackjack');
        } else if (wasOpen && !isOpen && $('scrBlackjack').classList.contains('active')) {
            showScreen('scrLobby');
        }
    },

    receivePrivateHand(data) {
        if (!data || data.player !== net.myName || !Array.isArray(data.hand) ||
            this.state.phase !== 'playing') return;
        this.myHand = data.hand;
        this.myStanding = !!data.stood;
        this.render();
    },

    cardElement(card) {
        const element = document.createElement('div');
        element.className = `blackjack-card${card.red ? ' is-red' : ''}`;
        const top = document.createElement('span');
        top.className = 'blackjack-card-corner';
        top.textContent = `${card.rank}${card.symbol}`;
        const center = document.createElement('span');
        center.className = 'blackjack-card-center';
        center.textContent = card.symbol;
        const bottom = document.createElement('span');
        bottom.className = 'blackjack-card-corner blackjack-card-corner-bottom';
        bottom.textContent = `${card.rank}${card.symbol}`;
        element.append(top, center, bottom);
        return element;
    },

    renderHand(container, hand) {
        container.replaceChildren();
        const cards = hand || [];
        container.style.setProperty('--n', cards.length);
        container.style.setProperty('--ov', cards.length > 4 ? '.62' : '.45');
        cards.forEach((card, index) => {
            const element = this.cardElement(card);
            element.style.setProperty('--i', index);
            container.appendChild(element);
        });
    },

    renderBacks(container, count) {
        container.replaceChildren();
        container.style.setProperty('--n', count);
        container.style.setProperty('--ov', count > 4 ? '.62' : '.45');
        for (let index = 0; index < count; index++) {
            const element = document.createElement('div');
            element.className = 'blackjack-card blackjack-card-back';
            element.style.setProperty('--i', index);
            element.innerHTML = '<svg viewBox="0 0 48 48" aria-hidden="true"><use href="#blackjackEye"></use></svg>';
            container.appendChild(element);
        }
    },

    // Other players' hands are never sent mid-hand, only how many cards they hold.
    cardCountFor(player) {
        if (net.role === 'host') return (this.state.hands[player] || []).length;
        const count = this.state.counts && this.state.counts[player];
        return Number.isInteger(count) ? count : 2;
    },

    clearSeats() {
        this.seatEls.clear();
        const seats = document.getElementById('blackjackSeats');
        if (seats) seats.replaceChildren();
    },

    // Seats are positioned from an angle and radius (CSS custom properties), so
    // changing them lets the browser glide each seat along the table rim.
    placeSeatPart(element, angle, radius) {
        element.style.setProperty('--a', `${angle.toFixed(2)}deg`);
        element.style.setProperty('--rad', `${radius}%`);
    },

    // Keeps a seat on the same turn of the circle so it never spins the long way round.
    nearestAngle(base, previous) {
        if (typeof previous !== 'number') return base;
        return base + 360 * Math.round((previous - base) / 360);
    },

    fadeIn(element, delay) {
        element.classList.add('is-entering');
        element.style.setProperty('--enter-delay', `${delay}ms`);
        element.addEventListener('animationend', () => {
            element.classList.remove('is-entering');
            element.style.removeProperty('--enter-delay');
        }, { once: true });
    },

    retireSeat(record) {
        [record.avatar, record.label, record.hand, record.badge].forEach(element => {
            if (!element) return;
            element.classList.add('is-leaving');
            setTimeout(() => element.remove(), 320);
        });
    },

    avatarElement() {
        const element = document.createElement('div');
        element.className = 'blackjack-avatar';
        element.innerHTML = '<svg viewBox="0 0 100 100" aria-hidden="true">' +
            '<path class="blackjack-limb-outline" d="M31 66 C19 54 20 36 33 22"></path>' +
            '<path class="blackjack-limb-outline" d="M69 66 C81 54 80 36 67 22"></path>' +
            '<path class="blackjack-limb-fill" d="M31 66 C19 54 20 36 33 22"></path>' +
            '<path class="blackjack-limb-fill" d="M69 66 C81 54 80 36 67 22"></path>' +
            '<ellipse class="blackjack-torso" cx="50" cy="70" rx="29" ry="15"></ellipse>' +
            '<circle class="blackjack-head" cx="50" cy="66" r="16"></circle></svg>';
        return element;
    },

    badgeElement(total, label, flags, existing) {
        const element = existing || document.createElement('div');
        element.className = `blackjack-badge${flags.winner ? ' is-winner' : ''}${flags.bust ? ' is-bust' : ''}`;
        element.replaceChildren();
        if (label) {
            const small = document.createElement('small');
            small.textContent = label;
            element.appendChild(small);
        }
        element.appendChild(document.createTextNode(String(total)));
        return element;
    },

    // Seats keep their join order around the table; each player sees the circle
    // rotated so that they sit at the bottom. Seat elements persist between
    // renders so a growing table animates: existing seats slide to their new
    // spots first, then the newcomer fades in.
    renderSeats() {
        const seats = document.getElementById('blackjackSeats');
        const wrap = document.getElementById('blackjackTableWrap');
        if (!seats) return;
        const order = this.state.participants;
        const total = order.length;
        const myIndex = order.indexOf(net.myName);
        const phase = this.state.phase;
        const resultByPlayer = {};
        if (phase === 'results') {
            this.state.results.forEach(result => { resultByPlayer[result.player] = result; });
        }
        if (wrap) wrap.dataset.crowd = total >= 7 ? 'many' : '';

        const hadSeats = this.seatEls.size > 0;
        this.seatEls.forEach((record, player) => {
            if (order.includes(player)) return;
            this.retireSeat(record);
            this.seatEls.delete(player);
        });

        order.forEach((player, index) => {
            const isMe = index === myIndex;
            const relative = myIndex >= 0 ? (index - myIndex + total) % total : index + 0.5;
            const baseAngle = 90 + (relative * 360) / total;
            const result = resultByPlayer[player];

            let record = this.seatEls.get(player);
            if (!record) {
                record = { angle: baseAngle, avatar: this.avatarElement(), label: document.createElement('div'), hand: null, badge: null };
                record.label.className = 'blackjack-seat-name';
                const delay = hadSeats ? 440 : 0;
                this.fadeIn(record.avatar, delay);
                this.fadeIn(record.label, delay);
                seats.append(record.avatar, record.label);
                this.seatEls.set(player, record);
            }
            record.angle = this.nearestAngle(baseAngle, record.angle);

            this.placeSeatPart(record.avatar, record.angle, 34);
            record.label.textContent = isMe ? 'YOU' : player;
            record.label.title = player;
            record.label.classList.toggle('is-winner', !!(result && result.winner));
            this.placeSeatPart(record.label, record.angle, 34);

            let showHand = false;
            if (phase === 'results' && result) {
                showHand = Array.isArray(result.cards) && result.cards.length > 0;
            } else if (phase === 'playing') {
                showHand = (isMe && this.myHand.length) ? true : this.cardCountFor(player) > 0;
            }
            if (showHand) {
                if (!record.hand) {
                    record.hand = document.createElement('div');
                    this.fadeIn(record.hand, 0);
                    seats.appendChild(record.hand);
                }
                record.hand.className = `blackjack-hand${isMe ? ' is-me' : ''}${record.hand.classList.contains('is-entering') ? ' is-entering' : ''}`;
                if (phase === 'results') this.renderHand(record.hand, result.cards);
                else if (isMe && this.myHand.length) this.renderHand(record.hand, this.myHand);
                else this.renderBacks(record.hand, this.cardCountFor(player));
                this.placeSeatPart(record.hand, record.angle, isMe ? 23.5 : 25.5);
            } else if (record.hand) {
                record.hand.remove();
                record.hand = null;
            }

            let badgeData = null;
            if (result) {
                const text = result.natural ? 'Blackjack' : result.bust ? 'Bust' : result.winner ? 'Winner' : '';
                badgeData = { total: result.total, text, flags: { winner: result.winner, bust: result.bust } };
            } else if (phase === 'playing' && isMe && this.myHand.length) {
                const ownTotal = this.scoreHand(this.myHand);
                badgeData = { total: ownTotal, text: ownTotal > 21 ? 'Bust' : '', flags: { bust: ownTotal > 21 } };
            }
            if (badgeData) {
                const isNewBadge = !record.badge;
                record.badge = this.badgeElement(badgeData.total, badgeData.text, badgeData.flags, record.badge);
                if (isNewBadge) {
                    this.fadeIn(record.badge, 0);
                    seats.appendChild(record.badge);
                }
                this.placeSeatPart(record.badge, record.angle, isMe ? 13.8 : 16);
            } else if (record.badge) {
                record.badge.remove();
                record.badge = null;
            }
        });
    },

    render() {
        const panel = document.getElementById('blackjackLobby');
        if (!panel) return;
        const roomIsLobby = !!room && room.phase === 'lobby';
        panel.hidden = !roomIsLobby || !this.state.open;
        const lobbyButton = document.getElementById('blackjackLobbyBtn');
        if (lobbyButton) lobbyButton.hidden = !roomIsLobby;
        if (panel.hidden) return;

        const joinButton = document.getElementById('blackjackJoinBtn');
        const botButton = document.getElementById('blackjackBotBtn');
        const startButton = document.getElementById('blackjackStartBtn');
        const endButton = document.getElementById('blackjackEndBtn');
        const actions = document.getElementById('blackjackActions');
        const deck = document.getElementById('blackjackDeck');
        const deckRing = document.getElementById('blackjackDeckRing');
        const status = document.getElementById('blackjackStatus');
        const controls = document.getElementById('blackjackControls');
        const chip = document.getElementById('blackjackPhaseChip');
        const seated = document.getElementById('blackjackSeated');
        const isParticipant = this.state.participants.includes(net.myName);
        const isHost = net.role === 'host';
        const isDealer = this.state.dealer === net.myName;
        const hasTestBot = this.state.participants.some(player =>
            typeof Bots !== 'undefined' && Bots.isBot(player));
        const ownStanding = isHost
            ? this.state.stood.includes(net.myName)
            : this.myStanding;
        const canAct = this.state.phase === 'playing' && isParticipant && !ownStanding;

        if (joinButton) {
            joinButton.hidden = !['waiting', 'results'].includes(this.state.phase);
            joinButton.textContent = isParticipant
                ? (this.state.phase === 'results' ? 'Leave next hand' : 'Leave table')
                : (this.state.phase === 'results' ? 'Join next hand' : 'Join Blackjack');
        }
        if (startButton) {
            startButton.hidden = !isDealer || !['waiting', 'results'].includes(this.state.phase);
            startButton.disabled = this.state.participants.length < 2;
            startButton.textContent = this.state.phase === 'results' ? 'Deal Again' : 'Deal Cards';
        }
        if (botButton) {
            botButton.hidden = !isHost || !['waiting', 'results'].includes(this.state.phase);
            botButton.disabled = hasTestBot;
            botButton.textContent = hasTestBot ? 'Room bots are playing' : 'Add bots to every mode';
        }
        if (endButton) endButton.hidden = !isDealer || this.state.phase !== 'playing';
        if (controls) controls.dataset.phase = this.state.phase;
        if (chip) {
            chip.textContent = this.state.phase === 'playing' ? 'Hand in play'
                : this.state.phase === 'results' ? 'Results' : 'Lobby';
        }
        if (seated) {
            const count = this.state.participants.length;
            seated.textContent = count ? `${count} seated` : '';
        }
        if (status) {
            if (this.state.phase === 'waiting') {
                if (!this.state.participants.length) {
                    status.textContent = 'No players have joined yet.';
                } else {
                    status.textContent = isDealer
                        ? 'You can deal when at least two players are seated.'
                        : 'The first player to join can deal when at least two players are seated.';
                }
            } else if (this.state.phase === 'playing') {
                if (!isParticipant) {
                    status.textContent = 'This hand is underway. Join the next hand after the results.';
                } else if (canAct) {
                    status.textContent = 'Tap the deck to draw \u2022 or stay out below you';
                } else {
                    status.textContent = `Your hand is locked. Waiting for the other players... ${(isHost ? this.state.stood.length : this.state.stoodCount)} of ${this.state.participants.length} done.`;
                }
            } else {
                const winners = this.state.results.filter(result => result.winner).map(result => result.player);
                const outcome = winners.length
                    ? `Winner${winners.length > 1 ? 's' : ''}: ${winners.join(', ')}.`
                    : 'Everyone busted \u2014 no winner this hand.';
                const next = this.state.dealer
                    ? (isDealer ? ' You deal next.' : ` ${this.state.dealer} deals next.`)
                    : '';
                status.textContent = outcome + next;
            }
        }
        if (actions) {
            actions.hidden = !canAct;
            actions.querySelectorAll('button').forEach(button => { button.disabled = !canAct; });
        }
        if (deck) deck.disabled = !canAct;
        if (deckRing) deckRing.hidden = !canAct;
        this.renderSeats();
    }
};

window.Blackjack = Blackjack;