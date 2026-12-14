const Roulette = {
    STARTING_BALANCE: 1000,
    MIN_CHIP: 10,
    CHIPS: [10, 25, 100, 250],
    LOANS: {
        bank: {
            label: 'The Bank', amount: 500, repayment: 650,
            benefit: 'Reliable transfer. The service fee is described as “a tiny rounding thing.”',
            joke: 'The paperwork is somehow more dangerous than the roulette wheel.'
        },
        friend: {
            label: 'A Friend', amount: 250, repayment: 300,
            benefit: 'Small, low-fee loan. Repayment reminders arrive in the group chat.',
            joke: 'They said “pay me back whenever.” Their group chat says otherwise.'
        },
        mafia: {
            label: 'The Mafia', amount: 1000, repayment: 1500,
            benefit: 'The biggest advance. Comes with a personal driver and a very specific deadline.',
            joke: 'They gave you a deadline, a briefcase, and a suspiciously nice pen.'
        },
        admin: {
            label: 'Admin', amount: 2000, repayment: 0, noRepayment: true,
            benefit: 'A sponsored 2,000-credit bonus. Watch the wall ad and keep every credit.',
            joke: 'Thanks for watching. The wall is very grateful.'
        }
    },
    WHEEL_ORDER: [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26],
    RED_NUMBERS: new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]),
    BETS: {
        straight: { label: 'Number', payout: 35 },
        red: { label: 'Red', payout: 1 },
        black: { label: 'Black', payout: 1 },
        even: { label: 'Even', payout: 1 },
        odd: { label: 'Odd', payout: 1 },
        low: { label: '1–18', payout: 1 },
        high: { label: '19–36', payout: 1 },
        dozen1: { label: '1st 12', payout: 2 },
        dozen2: { label: '2nd 12', payout: 2 },
        dozen3: { label: '3rd 12', payout: 2 },
        column1: { label: 'Column 1', payout: 2 },
        column2: { label: 'Column 2', payout: 2 },
        column3: { label: 'Column 3', payout: 2 }
    },
    state: {
        active: false,
        phase: 'closed',
        round: 0,
        players: [],
        balances: {},
        debts: {},
        loanedThisRound: {},
        loans: {},
        bets: {},
        locked: {},
        pendingCalls: {},
        result: null,
        outcomes: {}
    },
    myState: {
        balance: 0,
        debt: 0,
        bets: [],
        locked: false,
        participant: false,
        callPending: false,
        loanedLenders: [],
        loans: [],
        outcome: null,
        error: ''
    },
    selectedChip: 25,
    rotation: 0,
    spinTimer: null,
    spinAnimation: null,
    botTimers: [],

    handles(type) {
        return [
            'ROULETTE_SYNC', 'ROULETTE_PRIVATE', 'ROULETTE_BET',
            'ROULETTE_CLEAR', 'ROULETTE_LOCK', 'ROULETTE_CALL_LOAN',
            'ROULETTE_CANCEL_LOAN_CALL', 'ROULETTE_CALL_STATUS',
            'ROULETTE_WALL_KISS', 'ROULETTE_SPIN', 'ROULETTE_NEXT',
            'ROULETTE_CLOSE'
        ].includes(type);
    },

    reset() {
        if (this.spinTimer) clearTimeout(this.spinTimer);
        this.clearBotTimers();
        Object.values(this.state.pendingCalls || {}).forEach(call => clearTimeout(call.timer));
        this.spinTimer = null;
        if (this.spinAnimation) this.spinAnimation.cancel();
        this.spinAnimation = null;
        this.rotation = 0;
        this.state = {
            active: false, phase: 'closed', round: 0, players: [],
            balances: {}, debts: {}, loanedThisRound: {}, loans: {},
            bets: {}, locked: {}, pendingCalls: {}, result: null, outcomes: {}
        };
        this.myState = {
            balance: 0, debt: 0, bets: [], locked: false,
            participant: false, callPending: false, loanedLenders: [],
            loans: [], outcome: null, error: ''
        };
        this.render();
    },

    isActive() {
        return this.state.active === true;
    },

    setRepaymentEnabled(enabled) {
        if (net.role !== 'host' || room.phase !== 'lobby') return;
        room.rouletteRepaymentEnabled = enabled === true;
        if (typeof broadcastLobbySettings === 'function') broadcastLobbySettings();
        if (typeof updateLobbyUI === 'function') updateLobbyUI();
    },

    open() {
        if (net.role !== 'host' || room.phase !== 'lobby' ||
            room.gameMode !== 'casino' || room.casinoCategory !== 'roulette') return;
        if (!this.state.active) {
            this.state.active = true;
            this.beginRound();
        }
        showScreen('scrRoulette');
        this.render();
    },

    beginRound() {
        if (net.role !== 'host' || !this.state.active) return;
        if (this.spinTimer) clearTimeout(this.spinTimer);
        this.clearBotTimers();
        this.spinTimer = null;
        this.state.round += 1;
        this.state.players = [...room.players];
        this.state.phase = 'betting';
        this.state.result = null;
        this.state.outcomes = {};
        this.state.bets = {};
        this.state.locked = {};
        this.state.loanedThisRound = {};
        this.state.pendingCalls = {};
        this.state.players.forEach(player => {
            this.ensurePlayer(player);
            this.state.bets[player] = [];
            this.state.locked[player] = false;
            this.state.loanedThisRound[player] = [];
        });
        this.broadcastState();
        this.scheduleBotActions();
    },

    clearBotTimers() {
        this.botTimers.forEach(timer => clearTimeout(timer));
        this.botTimers = [];
    },

    scheduleBotActions() {
        if (net.role !== 'host' || typeof Bots === 'undefined') return;
        this.state.players.forEach(player => {
            if (!Bots.isBot(player)) return;
            const round = this.state.round;
            const timer = setTimeout(() => {
                this.botTimers = this.botTimers.filter(pendingTimer => pendingTimer !== timer);
                if (!this.state.active || this.state.phase !== 'betting' ||
                    this.state.round !== round || !this.state.players.includes(player) ||
                    this.state.locked[player]) return;

                const balance = this.state.balances[player] || 0;
                const availableChips = this.CHIPS.filter(amount => amount <= balance);
                if (availableChips.length > 0) {
                    const types = Object.keys(this.BETS);
                    const type = types[Math.floor(Math.random() * types.length)];
                    const value = type === 'straight' ? Math.floor(Math.random() * 37) : null;
                    const amount = availableChips[Math.floor(Math.random() * availableChips.length)];
                    this.handleHostAction({ type: 'ROULETTE_BET', bet: { type, value }, amount }, player);
                }
                if (this.state.phase === 'betting' && !this.state.locked[player]) {
                    this.handleHostAction({ type: 'ROULETTE_LOCK' }, player);
                }
            }, Bots.decisionDelay());
            this.botTimers.push(timer);
        });
    },

    ensurePlayer(player) {
        if (!Object.prototype.hasOwnProperty.call(this.state.balances, player)) {
            this.state.balances[player] = this.STARTING_BALANCE;
            this.state.debts[player] = 0;
            this.state.loans[player] = [];
        }
        if (!Array.isArray(this.state.loans[player])) this.state.loans[player] = [];
    },

    addPlayerForNextRound(player) {
        if (net.role !== 'host' || !player || this.state.players.includes(player)) return;
        this.ensurePlayer(player);
    },

    onPlayerDisconnected(player) {
        if (net.role !== 'host' || !this.state.active ||
            this.state.phase !== 'betting' || !this.state.players.includes(player)) return;
        this.cancelLoanCall(player, 'The call dropped. Try again next round.');
        this.state.locked[player] = true;
        this.broadcastState();
    },

    onPlayerLeft(player) {
        if (net.role !== 'host' || !this.state.active) return;
        if (this.state.phase === 'spinning') return;
        this.cancelLoanCall(player, 'The call ended because you left the room.');
        if (this.state.phase === 'betting') {
            const refund = this.totalBet(this.state.bets[player] || []);
            this.state.balances[player] = (this.state.balances[player] || 0) + refund;
        }
        this.state.players = this.state.players.filter(name => name !== player);
        delete this.state.bets[player];
        delete this.state.locked[player];
        delete this.state.outcomes[player];
        this.broadcastState();
    },

    closeTable() {
        if (net.role !== 'host' || !this.state.active ||
            this.state.phase === 'spinning' || Object.keys(this.state.pendingCalls).length > 0) return;
        this.clearBotTimers();
        if (this.state.phase === 'betting') {
            this.state.players.forEach(player => {
                const refund = this.totalBet(this.state.bets[player] || []);
                this.state.balances[player] = (this.state.balances[player] || 0) + refund;
            });
        }
        this.state.active = false;
        this.state.phase = 'closed';
        this.state.players = [];
        this.broadcastState();
        showScreen('scrLobby');
    },

    selectChip(amount) {
        if (!this.CHIPS.includes(Number(amount))) return;
        this.selectedChip = Number(amount);
        this.render();
    },

    placeBet(type, value) {
        if (!this.canBet()) return;
        const bet = this.normalizeBet(type, value);
        if (!bet) return;
        this.sendRequest({ type: 'ROULETTE_BET', bet, amount: this.selectedChip });
    },

    clearBets() {
        if (!this.canBet()) return;
        this.sendRequest({ type: 'ROULETTE_CLEAR' });
    },

    lockBets() {
        if (!this.canBet()) return;
        this.sendRequest({ type: 'ROULETTE_LOCK' });
    },

    startLoanCall(lender) {
        if (!Object.prototype.hasOwnProperty.call(this.LOANS, lender) || !this.canBorrow()) return;
        if (window.Phone) {
            Phone.showRouletteCallStatus({
                status: 'dialing', lender, message: `Calling ${this.LOANS[lender].label}…`
            });
        }
        this.sendRequest({ type: 'ROULETTE_CALL_LOAN', lender });
    },

    beginHostedLoanCall(player, lender) {
        const loan = this.LOANS[lender];
        const availableLenders = this.state.loanedThisRound[player] || [];
        let error = '';
        if (!loan) error = 'That lender is not available.';
        else if (!this.state.active || this.state.phase !== 'betting' ||
            !this.state.players.includes(player) || this.state.locked[player]) {
            error = 'You can only call while bets are open.';
        } else if (this.state.pendingCalls[player]) {
            error = 'You already have a call in progress.';
        } else if (availableLenders.includes(lender)) {
            error = 'You already called this lender this round.';
        }
        if (error) {
            this.sendCallStatus(player, { status: 'failed', lender, message: error });
            return;
        }

        const waitMs = 1800 + Math.floor(Math.random() * 2200);
        availableLenders.push(lender);
        this.state.loanedThisRound[player] = availableLenders;
        const pending = { lender, timer: null };
        this.state.pendingCalls[player] = pending;
        this.sendCallStatus(player, {
            status: 'ringing', lender, waitMs,
            message: `${loan.label} is letting it ring…`
        });
        this.broadcastState();
        pending.timer = setTimeout(() => {
            if (this.state.pendingCalls[player] !== pending) return;
            if (!this.state.active || this.state.phase !== 'betting' ||
                !this.state.players.includes(player) || this.state.locked[player]) {
                this.cancelLoanCall(player, 'The call failed. Try again next round.');
                this.broadcastState();
                return;
            }
            this.sendCallStatus(player, loan.noRepayment
                ? { status: 'wall-ad', lender, message: 'Sponsored message' }
                : { status: 'answered', lender, message: `${loan.label} picked up.` });
            pending.timer = setTimeout(() => {
                if (this.state.pendingCalls[player] !== pending) return;
                const loanResult = this.applyLoan(player, lender);
                delete this.state.pendingCalls[player];
                if (loanResult.error) {
                    this.broadcastState();
                    this.sendCallStatus(player, {
                        status: 'failed', lender, message: loanResult.error
                    });
                } else {
                    this.sendCallStatus(player, {
                        status: 'ended', lender, message: `Call ended. ${loanResult.notice}`
                    });
                    if (loan.noRepayment) this.broadcastWallKiss(player);
                    this.broadcastState();
                }
            }, loan.noRepayment ? 3000 : 2400);
        }, waitMs);
    },

    cancelLoanCall(player, message, status = 'failed') {
        const pending = this.state.pendingCalls[player];
        if (!pending) return;
        clearTimeout(pending.timer);
        delete this.state.pendingCalls[player];
        this.sendCallStatus(player, {
            status, lender: pending.lender, message
        });
    },

    sendCallStatus(player, status) {
        if (net.role !== 'host') return;
        sendToPlayer(player, { type: 'ROULETTE_CALL_STATUS', player, ...status });
    },

    broadcastWallKiss(player) {
        if (net.role !== 'host') return;
        broadcastToAll({ type: 'ROULETTE_WALL_KISS', playerName: player });
    },

    openLoanPhone() {
        if (window.Phone) Phone.openRouletteLoans();
    },

    spin() {
        if (net.role !== 'host' || !this.state.active ||
            this.state.phase !== 'betting' || this.state.players.length === 0 ||
            Object.keys(this.state.pendingCalls).length > 0 ||
            !this.state.players.every(player => this.state.locked[player])) return;
        this.state.phase = 'spinning';
        this.state.result = Math.floor(Math.random() * 37);
        this.animateSpin(this.state.result);
        this.broadcastState();
        this.spinTimer = setTimeout(() => {
            this.spinTimer = null;
            if (!this.state.active || this.state.phase !== 'spinning') return;
            this.state.phase = 'results';
            this.settleBets(this.state.result);
            this.broadcastState();
        }, 3600);
    },

    nextRound() {
        if (net.role !== 'host' || !this.state.active || this.state.phase !== 'results') return;
        this.beginRound();
    },

    settleBets(result) {
        this.state.players.forEach(player => {
            const bets = this.state.bets[player] || [];
            const stake = this.totalBet(bets);
            let grossWinnings = 0;
            bets.forEach(bet => {
                if (this.betWins(bet, result)) {
                    grossWinnings += bet.amount * (this.BETS[bet.type].payout + 1);
                }
            });
            let balance = this.state.balances[player] || 0;
            balance += grossWinnings;
            const dueRepayment = this.repayLoans(
                player,
                balance,
                loan => loan.dueRound !== null && loan.dueRound <= this.state.round
            );
            balance -= dueRepayment;
            const ordinaryRepayment = this.repayLoans(
                player,
                Math.min(balance, Math.floor(grossWinnings * 0.25)),
                loan => loan.dueRound === null
            );
            balance -= ordinaryRepayment;
            const repayment = dueRepayment + ordinaryRepayment;
            const debt = this.state.debts[player] || 0;
            const profit = grossWinnings - stake - repayment;
            this.state.balances[player] = balance;
            this.state.outcomes[player] = {
                stake, grossWinnings, profit, repayment,
                balance, debt,
                message: profit > 0
                    ? `You netted ${profit.toLocaleString()} credits${repayment ? `; ${repayment.toLocaleString()} went to your loans` : ''}.`
                    : profit < 0
                        ? `You lost ${Math.abs(profit).toLocaleString()} credits${repayment ? `; ${repayment.toLocaleString()} went to your loans` : ''}.`
                        : 'You broke even.'
            };
        });
    },

    repayLoans(player, available, predicate) {
        let paid = 0;
        const loans = this.state.loans[player] || [];
        for (const loan of loans) {
            if (available - paid <= 0) break;
            if (!predicate(loan) || loan.remaining <= 0) continue;
            const payment = Math.min(available - paid, loan.remaining);
            loan.remaining -= payment;
            paid += payment;
        }
        this.state.loans[player] = loans.filter(loan => loan.remaining > 0);
        this.state.debts[player] = this.state.loans[player]
            .reduce((total, loan) => total + loan.remaining, 0);
        return paid;
    },

    betWins(bet, result) {
        switch (bet.type) {
            case 'straight': return result === bet.value;
            case 'red': return this.RED_NUMBERS.has(result);
            case 'black': return result !== 0 && !this.RED_NUMBERS.has(result);
            case 'even': return result !== 0 && result % 2 === 0;
            case 'odd': return result % 2 === 1;
            case 'low': return result >= 1 && result <= 18;
            case 'high': return result >= 19 && result <= 36;
            case 'dozen1': return result >= 1 && result <= 12;
            case 'dozen2': return result >= 13 && result <= 24;
            case 'dozen3': return result >= 25 && result <= 36;
            case 'column1': return result > 0 && result % 3 === 1;
            case 'column2': return result > 0 && result % 3 === 2;
            case 'column3': return result > 0 && result % 3 === 0;
            default: return false;
        }
    },

    normalizeBet(type, value) {
        if (!Object.prototype.hasOwnProperty.call(this.BETS, type)) return null;
        if (type === 'straight') {
            const number = Number(value);
            if (!Number.isInteger(number) || number < 0 || number > 36) return null;
            return { type, value: number };
        }
        return { type, value: null };
    },

    totalBet(bets) {
        return bets.reduce((total, bet) => total + bet.amount, 0);
    },

    canBorrow() {
        return this.state.active && this.state.phase === 'betting' &&
            this.myState.participant && !this.myState.locked &&
            !this.myState.callPending &&
            this.myState.loanedLenders.length < Object.keys(this.LOANS).length;
    },

    canBet() {
        return this.state.active && this.state.phase === 'betting' &&
            this.myState.participant && !this.myState.locked && !this.myState.callPending;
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
            console.error('Could not send the Roulette action to the host.', error);
            showToast('Could not reach the host. Please try again.');
        }
    },

    handleNetwork(data, connection) {
        if (data.type === 'ROULETTE_SYNC') {
            if (net.role !== 'host') this.receivePublicState(data.state);
            return;
        }
        if (data.type === 'ROULETTE_PRIVATE') {
            if (data.player === net.myName) this.receivePrivateState(data.state, data.error, data.notice);
            return;
        }
        if (data.type === 'ROULETTE_CALL_STATUS') {
            if (data.player === net.myName && window.Phone) Phone.showRouletteCallStatus(data);
            return;
        }
        if (data.type === 'ROULETTE_WALL_KISS') {
            if ((net.role !== 'host' || !connection) && typeof data.playerName === 'string' &&
                data.playerName !== net.myName &&
                room.players.includes(data.playerName) && window.Phone) {
                Phone.showWallKissNotification(data.playerName);
            }
            return;
        }
        if (net.role !== 'host') return;
        if (connection) {
            if (!['ROULETTE_BET', 'ROULETTE_CLEAR', 'ROULETTE_LOCK', 'ROULETTE_CALL_LOAN', 'ROULETTE_CANCEL_LOAN_CALL'].includes(data.type)) return;
            this.handleHostAction(data, connection._kickName);
            return;
        }
        if (net.myName !== data.player) return;
        if (data.type === 'ROULETTE_SPIN') this.spin();
        else if (data.type === 'ROULETTE_NEXT') this.nextRound();
        else if (data.type === 'ROULETTE_CLOSE') this.closeTable();
        else this.handleHostAction(data, data.player);
    },

    handleHostAction(data, player) {
        if (net.role !== 'host') return;
        if (data.type === 'ROULETTE_CALL_LOAN') {
            this.beginHostedLoanCall(player, data.lender);
            return;
        }
        if (data.type === 'ROULETTE_CANCEL_LOAN_CALL') {
            this.cancelLoanCall(player, 'You ended the call.', 'cancelled');
            this.broadcastState();
            return;
        }
        if (!this.state.active ||
            this.state.phase !== 'betting' || !this.state.players.includes(player) ||
            this.state.locked[player]) return;
        this.ensurePlayer(player);
        this.state.bets[player] = this.state.bets[player] || [];
        let error = '';
        let notice = '';
        if (data.type === 'ROULETTE_BET') {
            const bet = data.bet && this.normalizeBet(data.bet.type, data.bet.value);
            const amount = Number(data.amount);
            if (!bet || !this.CHIPS.includes(amount)) {
                error = 'That bet is not valid.';
            } else if (this.state.bets[player].length >= 30 &&
                !this.state.bets[player].some(item => item.type === bet.type && item.value === bet.value)) {
                error = 'The table is full. Clear a bet before adding another.';
            } else if ((this.state.balances[player] || 0) < amount) {
                error = 'Not enough credits. Try a smaller chip or ask for a loan.';
            } else {
                const existing = this.state.bets[player].find(item =>
                    item.type === bet.type && item.value === bet.value);
                if (existing) existing.amount += amount;
                else this.state.bets[player].push({ ...bet, amount });
                this.state.balances[player] -= amount;
            }
        } else if (data.type === 'ROULETTE_CLEAR') {
            this.state.balances[player] += this.totalBet(this.state.bets[player]);
            this.state.bets[player] = [];
        } else if (data.type === 'ROULETTE_LOCK') {
            this.state.locked[player] = true;
        } else {
            return;
        }
        this.broadcastState();
        if (error || notice) this.sendPrivateState(player, error, notice);
    },

    applyLoan(player, lender) {
        const loan = this.LOANS[lender];
        if (!loan) return { error: 'That lender is not available.', notice: '' };
        const amount = loan.amount;
        const repayment = loan.repayment;
        if (loan.noRepayment) {
            this.state.balances[player] += amount;
            return {
                error: '',
                notice: `${loan.joke} You received ${amount.toLocaleString()} free credits. No repayment required.`
            };
        }
        const dueRound = room.rouletteRepaymentEnabled === true ? this.state.round + 5 : null;
        this.state.balances[player] += amount;
        const newLoan = {
            lender,
            amount,
            remaining: repayment,
            dueRound
        };
        this.state.loans[player].push(newLoan);
        this.state.debts[player] += repayment;
        const oldLoanPayment = this.repayLoans(
            player,
            this.state.balances[player],
            existing => existing !== newLoan &&
                existing.dueRound !== null && existing.dueRound <= this.state.round
        );
        this.state.balances[player] -= oldLoanPayment;
        return {
            error: '',
            notice: `${loan.joke} You borrowed ${amount} credits; ${repayment} ${
                dueRound === null ? 'will be repaid from future winnings' : `is due by Roulette round ${dueRound}`
            }.${oldLoanPayment ? ` ${oldLoanPayment} credits paid older overdue loans.` : ''}`
        };
    },

    publicState() {
        return {
            active: this.state.active,
            phase: this.state.phase,
            round: this.state.round,
            playerCount: this.state.players.length,
            lockedCount: this.state.players.filter(player => this.state.locked[player]).length,
            players: [...room.players],
            callCount: Object.keys(this.state.pendingCalls).length,
            repaymentEnabled: room.rouletteRepaymentEnabled === true,
            result: this.state.result
        };
    },

    privateState(player) {
        const participant = this.state.players.includes(player);
        const outcome = this.state.outcomes[player] || null;
        return {
            balance: this.state.balances[player] || 0,
            debt: this.state.debts[player] || 0,
            bets: participant ? (this.state.bets[player] || []).map(bet => ({ ...bet })) : [],
            locked: participant && !!this.state.locked[player],
            participant,
            callPending: !!this.state.pendingCalls[player],
            loanedLenders: (this.state.loanedThisRound[player] || []).slice(),
            loans: (this.state.loans[player] || []).map(loan => ({
                lender: loan.lender,
                amount: loan.amount,
                remaining: loan.remaining,
                dueRound: loan.dueRound,
                overdue: loan.dueRound !== null && loan.dueRound <= this.state.round
            })),
            outcome
        };
    },

    sendPrivateState(player, error = '', notice = '') {
        if (net.role !== 'host') return;
        sendToPlayer(player, {
            type: 'ROULETTE_PRIVATE', player,
            state: this.privateState(player),
            error, notice
        });
    },

    sendStateToConnection(connection, player) {
        if (net.role !== 'host' || !connection || !connection.open) return;
        connection.send({ type: 'ROULETTE_SYNC', state: this.publicState() });
        connection.send({
            type: 'ROULETTE_PRIVATE', player,
            state: this.privateState(player)
        });
    },

    broadcastState() {
        if (net.role !== 'host') return;
        broadcastToAll({ type: 'ROULETTE_SYNC', state: this.publicState() });
        this.state.players.forEach(player => this.sendPrivateState(player));
        this.render();
    },

    receivePublicState(state) {
        if (!state || typeof state.active !== 'boolean' ||
            !['closed', 'betting', 'spinning', 'results'].includes(state.phase)) return;
        const wasActive = this.state.active;
        this.state.active = state.active;
        this.state.phase = state.phase;
        this.state.round = Number.isInteger(state.round) ? state.round : 0;
        this.state.playerCount = Number.isInteger(state.playerCount) ? state.playerCount : 0;
        this.state.lockedCount = Number.isInteger(state.lockedCount) ? state.lockedCount : 0;
        this.state.callCount = Number.isInteger(state.callCount) ? state.callCount : 0;
        room.rouletteRepaymentEnabled = state.repaymentEnabled === true;
        if (Array.isArray(state.players)) {
            room.players = state.players.filter(name => typeof name === 'string');
            room.gameMode = 'casino';
            room.casinoCategory = 'roulette';
        }
        this.state.result = Number.isInteger(state.result) && state.result >= 0 && state.result <= 36
            ? state.result
            : null;
        if (state.phase === 'spinning' && this.state.result !== null) this.animateSpin(this.state.result);
        this.render();
        if (!wasActive && this.state.active) showScreen('scrRoulette');
        else if (wasActive && !this.state.active && $('scrRoulette').classList.contains('active')) {
            if (typeof updateLobbyUI === 'function') updateLobbyUI();
            showScreen('scrLobby');
        }
    },

    receivePrivateState(state, error = '', notice = '') {
        if (!state || typeof state !== 'object') return;
        this.myState.balance = Number.isFinite(state.balance) ? state.balance : 0;
        this.myState.debt = Number.isFinite(state.debt) ? state.debt : 0;
        this.myState.bets = Array.isArray(state.bets) ? state.bets : [];
        this.myState.locked = state.locked === true;
        this.myState.participant = state.participant === true;
        this.myState.callPending = state.callPending === true;
        this.myState.loanedLenders = Array.isArray(state.loanedLenders)
            ? state.loanedLenders.filter(lender => Object.prototype.hasOwnProperty.call(this.LOANS, lender))
            : [];
        this.myState.loans = Array.isArray(state.loans) ? state.loans : [];
        this.myState.outcome = state.outcome && typeof state.outcome === 'object' ? state.outcome : null;
        this.myState.error = typeof error === 'string' ? error : '';
        if (notice) showToast(notice);
        if (window.Phone && Phone.activeApp === 'roulette-loans') Phone.renderRouletteLoans();
        this.render();
    },

    animateSpin(result) {
        const rotor = document.getElementById('rouletteRotor');
        if (!rotor || typeof rotor.animate !== 'function') return;
        if (this.spinAnimation) this.spinAnimation.cancel();
        const count = this.WHEEL_ORDER.length;
        const step = 360 / count;
        const target = result === null
            ? this.rotation + 360 * 8
            : this.rotation + 360 * 8 + ((360 - (this.WHEEL_ORDER.indexOf(result) * step) - this.rotation % 360 + 360) % 360);
        this.spinAnimation = rotor.animate(
            [{ transform: `rotate(${this.rotation}deg)` }, { transform: `rotate(${target}deg)` }],
            { duration: 3400, easing: 'cubic-bezier(.12,.62,.08,1)', fill: 'forwards' }
        );
        this.spinAnimation.onfinish = () => {
            this.rotation = ((target % 360) + 360) % 360;
            rotor.style.transform = `rotate(${this.rotation}deg)`;
            this.spinAnimation = null;
        };
    },

    renderWheel() {
        const rotor = document.getElementById('rouletteRotor');
        if (!rotor || rotor.childElementCount) return;
        const step = 360 / this.WHEEL_ORDER.length;
        this.WHEEL_ORDER.forEach((number, index) => {
            const pocket = document.createElement('span');
            pocket.className = `roulette-pocket ${number === 0 ? 'is-green' : this.RED_NUMBERS.has(number) ? 'is-red' : 'is-black'}`;
            pocket.textContent = String(number);
            pocket.style.transform = `translate(-50%, -50%) rotate(${index * step}deg) translateY(var(--roulette-pocket-offset)) rotate(${-index * step}deg)`;
            rotor.appendChild(pocket);
        });
        rotor.style.transform = `rotate(${this.rotation}deg)`;
    },

    renderBoard() {
        const board = document.getElementById('rouletteNumberGrid');
        if (!board || board.childElementCount) return;
        const zero = this.numberButton(0);
        zero.classList.add('roulette-zero');
        zero.style.gridRow = '1 / span 3';
        zero.style.gridColumn = '1';
        board.appendChild(zero);
        for (let row = 0; row < 3; row += 1) {
            for (let column = 1; column <= 12; column += 1) {
                const number = column * 3 - row;
                const button = this.numberButton(number);
                button.style.gridRow = String(row + 1);
                button.style.gridColumn = String(column + 1);
                board.appendChild(button);
            }
        }
    },

    numberButton(number) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `roulette-number ${number === 0 ? 'is-green' : this.RED_NUMBERS.has(number) ? 'is-red' : 'is-black'}`;
        button.textContent = String(number);
        button.setAttribute('aria-label', `Bet on ${number}`);
        button.addEventListener('click', () => this.placeBet('straight', number));
        return button;
    },

    renderOutsideBets() {
        const grid = document.getElementById('rouletteOutsideBets');
        if (!grid || grid.childElementCount) return;
        const outside = [
            ['dozen1', '1st 12'], ['dozen2', '2nd 12'], ['dozen3', '3rd 12'],
            ['column1', 'Column 1'], ['column2', 'Column 2'], ['column3', 'Column 3'],
            ['low', '1–18'], ['even', 'Even'], ['red', 'Red'], ['black', 'Black'], ['odd', 'Odd'], ['high', '19–36']
        ];
        outside.forEach(([type, label]) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = `roulette-outside-bet${type === 'red' ? ' is-red' : type === 'black' ? ' is-black' : ''}`;
            button.textContent = label;
            button.addEventListener('click', () => this.placeBet(type));
            grid.appendChild(button);
        });
    },

    formatBet(bet) {
        const definition = this.BETS[bet.type];
        return `${definition ? definition.label : 'Bet'}${bet.type === 'straight' ? ` ${bet.value}` : ''} · ${bet.amount}`;
    },

    renderLoanOptions() {
        const callButton = document.getElementById('rouletteCallLoanBtn');
        if (callButton) callButton.hidden = !this.canBorrow();
    },

    render() {
        const screen = document.getElementById('scrRoulette');
        if (!screen) return;
        this.renderWheel();
        this.renderBoard();
        this.renderOutsideBets();
        const active = this.state.active === true;
        const betting = active && this.state.phase === 'betting' &&
            this.myState.participant && !this.myState.locked && !this.myState.callPending;
        const status = document.getElementById('rouletteStatus');
        const resultLabel = document.getElementById('rouletteResult');
        const balance = document.getElementById('rouletteBalance');
        const debt = document.getElementById('rouletteDebt');
        const betList = document.getElementById('rouletteMyBets');
        const lockButton = document.getElementById('rouletteLockBtn');
        const clearButton = document.getElementById('rouletteClearBtn');
        const hostSpinButton = document.getElementById('rouletteSpinBtn');
        const nextButton = document.getElementById('rouletteNextBtn');
        const closeButton = document.getElementById('rouletteCloseBtn');
        const error = document.getElementById('rouletteMessage');
        const ready = Number.isInteger(this.state.lockedCount)
            ? this.state.lockedCount
            : this.state.players.filter(player => this.state.locked[player]).length;
        const total = Number.isInteger(this.state.playerCount)
            ? this.state.playerCount
            : this.state.players.length;
        const allLocked = total > 0 && ready >= total;
        const callCount = Number.isInteger(this.state.callCount)
            ? this.state.callCount
            : Object.keys(this.state.pendingCalls || {}).length;
        const hostReadyToSpin = net.role === 'host' && active &&
            this.state.phase === 'betting' && allLocked && callCount === 0;

        balance.textContent = `${this.myState.balance.toLocaleString()} credits`;
        debt.textContent = this.myState.debt > 0 ? `Loan balance: ${this.myState.debt.toLocaleString()} credits` : 'No loans';
        error.textContent = this.myState.error || '';
        error.hidden = !this.myState.error;
        betList.replaceChildren();
        this.myState.bets.forEach(bet => {
            const item = document.createElement('li');
            item.textContent = this.formatBet(bet);
            betList.appendChild(item);
        });
        if (this.myState.bets.length === 0) {
            const empty = document.createElement('li');
            empty.className = 'roulette-empty-bet';
            empty.textContent = 'No bets yet';
            betList.appendChild(empty);
        }

        document.querySelectorAll('.roulette-chip').forEach(button => {
            button.classList.toggle('is-selected', Number(button.dataset.chip) === this.selectedChip);
            button.disabled = !betting;
        });
        document.querySelectorAll('.roulette-number, .roulette-outside-bet').forEach(button => {
            button.disabled = !betting;
        });
        clearButton.disabled = !betting || this.myState.bets.length === 0;
        lockButton.disabled = !betting;
        lockButton.hidden = !this.myState.participant || !active ||
            this.state.phase !== 'betting' || hostReadyToSpin;
        lockButton.textContent = this.myState.locked ? 'Bets Locked' : 'Lock Bets';
        clearButton.hidden = !this.myState.participant || !active ||
            this.state.phase !== 'betting' || this.myState.bets.length === 0;
        hostSpinButton.hidden = !hostReadyToSpin;
        hostSpinButton.disabled = !hostReadyToSpin;
        hostSpinButton.textContent = 'Spin';
        nextButton.hidden = net.role !== 'host' || !active || this.state.phase !== 'results';
        closeButton.hidden = net.role !== 'host' || !active || this.state.phase === 'spinning';
        closeButton.disabled = callCount > 0;
        this.renderLoanOptions();

        if (!active) {
            status.textContent = 'Waiting for the host to open the table.';
        } else if (callCount > 0) {
            status.textContent = 'A lender is picking up…';
        } else if (this.state.phase === 'betting') {
            if (!this.myState.participant) {
                status.textContent = 'Watching this round. You can play next round.';
            } else if (allLocked) {
                status.textContent = net.role === 'host'
                    ? 'Everyone is locked in. The wheel is ready to spin.'
                    : 'Everyone is locked in. Waiting for the host to spin.';
            } else if (this.myState.locked) {
                status.textContent = `Your bets are locked · ${ready}/${total} ready`;
            } else {
                status.textContent = `Place your bets · ${ready}/${total} locked`;
            }
        } else if (this.state.phase === 'spinning') {
            status.textContent = 'The wheel is spinning…';
        } else {
            status.textContent = `Round ${this.state.round} · ${ready}/${total} locked`;
        }
        if (this.state.phase === 'results' && this.state.result !== null) {
            const color = this.state.result === 0 ? 'Green' : this.RED_NUMBERS.has(this.state.result) ? 'Red' : 'Black';
            resultLabel.textContent = `Result: ${this.state.result} · ${color}`;
            resultLabel.hidden = false;
        } else {
            resultLabel.hidden = true;
        }
        const outcome = this.myState.outcome;
        const outcomeLabel = document.getElementById('rouletteOutcome');
        if (outcome) {
            const sign = outcome.profit > 0 ? '+' : outcome.profit < 0 ? '-' : '';
            const amount = Math.abs(outcome.profit).toLocaleString();
            const repayment = outcome.repayment
                ? ` · ${outcome.repayment.toLocaleString()} repaid`
                : '';
            outcomeLabel.textContent = `${sign}${amount} credits${repayment}`;
        } else {
            outcomeLabel.textContent = '';
        }
        outcomeLabel.classList.toggle('is-positive', !!outcome && outcome.profit > 0);
        outcomeLabel.classList.toggle('is-negative', !!outcome && outcome.profit < 0);
        outcomeLabel.hidden = !outcome || this.state.phase !== 'results';
        screen.dataset.phase = active ? this.state.phase : 'closed';
    }
};

window.Roulette = Roulette;
