const PHONE_GEMINI_ERROR_CHANCE = 0.04;
const PHONE_GEMINI_ERROR_MESSAGES = [
    "Oops, I hit a small snag while putting that answer together. Try asking again?",
    "Sorry, I lost that thought for a moment. Send your question once more and I'll try again."
];

const Phone = {
    homePresses: 0,
    crackPresses: 0,
    available: true,
    subjectActive: false,
    eventTimer: null,
    notificationTimer: null,
    notificationPeekTimer: null,
    shutdownTimer: null,
    freezeTimer: null,
    selfieTimer: null,
    controlView: null,
    infoView: null,
    settingsView: null,
    coinView: null,
    confessionView: null,
    slotView: null,
    rouletteLoansView: null,
    rouletteSelectedLender: '',
    rouletteCall: null,
    roulettePhoneTab: 'contacts',
    rouletteCallHistory: [],
    activeRouletteCallRecord: null,
    stage: null,
    activeApp: null,
    slotMode: null,
    profileColor: null,
    returnApp: null,
    homeReturnApp: null,
    coinPhase: 'target',
    infoContext: null,
    selectedSuggestion: '',
    infoHistory: [],
    doNotDisturb: false,
    airplaneMode: false,
    wifiEnabled: true,
    bluetoothEnabled: false,
    wirelessBeforeAirplane: null,

    init() {
        this.stage = document.getElementById('subjectPhoneStage');
        this.controlView = document.getElementById('phoneControlView');
        this.infoView = document.getElementById('phoneInfoView');
        this.settingsView = document.getElementById('phoneSettingsView');
        this.coinView = document.getElementById('phoneCoinView');
        this.confessionView = document.getElementById('phoneConfessionView');
        this.slotView = document.getElementById('phoneSlotView');
        this.rouletteLoansView = document.getElementById('phoneRouletteLoansView');
        const rouletteSearch = document.getElementById('phoneRouletteSearchInput');
        if (rouletteSearch) {
            rouletteSearch.addEventListener('input', () => this.renderRouletteLoans());
        }

        const app = document.querySelector('.app-container');
        if (app && this.stage && this.stage.parentElement !== app) {
            this.stage.classList.add('shared-phone-stage');
            app.appendChild(this.stage);
        }
        this.mountCoinPanels();
        this.mountConfessionPanel();

        document.querySelectorAll('[data-phone-control]').forEach(button => {
            button.addEventListener('click', () => this.pressControl(button));
        });

        const device = document.getElementById('phoneDevice');
        if (device) {
            device.addEventListener('click', event => {
                const button = event.target instanceof Element ? event.target.closest('button') : null;
                if (!button || button.disabled || !window.Sound ||
                    typeof window.Sound.playEffect !== 'function') return;
                if (button.classList.contains('phone-camera-button')) return;
                window.Sound.playEffect('phoneVibration');
            });
        }

        [['phoneBrightness', 'brightness'], ['phoneVolume', 'volume']].forEach(([id, name]) => {
            const slider = document.getElementById(id);
            if (slider) {
                slider.addEventListener('input', () => this.adjustSlider(slider, name));
                if (name === 'brightness') this.applyBrightness(Number(slider.value) / 100);
            }
        });

        this.renderCracks();
        this.updateClock();
        this.updateConnectivityVisuals();
        this.refreshScreenControls();
        window.setInterval(() => this.updateClock(), 30000);
    },

    mountCoinPanels() {
        const mounts = [
            {
                id: 'phoneCoinTargetPanel',
                source: 'scrCoinPhase1',
                selectors: ['.lobby-header', '#coinSubjectSelectionBox', '#coinNonSubjectWaitingBox']
            },
            {
                id: 'phoneCoinSidePanel',
                source: 'scrCoinPhase2',
                selectors: ['.brand-header', '#coinMatrixSubjectControls', '#coinMatrixWaitNotice']
            },
            {
                id: 'phoneCoinFlipPanel',
                source: 'scrCoinStage',
                selectors: [
                    '.lobby-header', '#coinTapInstruction', '.coin-stage',
                    '#coinOutcomeBanner', '#coinRevealedQuestionCard', '#coinNextRoundBtn'
                ]
            },
            {
                id: 'phoneCoinReputationPanel',
                source: 'scrCoinReputation',
                selectors: [
                    '.lobby-header', '#coinReputationRound', '#coinReputationTimer',
                    '.prompt-box', '.section-title', '#coinReputationActions',
                    '#coinReputationStatus', '#coinReputationChart', '#coinReputationNextBtn'
                ]
            }
        ];
        mounts.forEach(({ id, source, selectors }) => {
            const target = document.getElementById(id);
            const screen = document.getElementById(source);
            if (!target || !screen) return;
            selectors.forEach(selector => {
                const element = screen.querySelector(selector);
                if (element) target.appendChild(element);
            });
        });
    },

    mountConfessionPanel() {
        const target = document.getElementById('phoneConfessionPanel');
        const footer = document.getElementById('phoneConfessionFooter');
        const screen = document.getElementById('scrSocialMode');
        if (!target || !screen) return;
        while (screen.firstElementChild) {
            const element = screen.firstElementChild;
            if (footer && element.id === 'socialModeNextBtn') footer.appendChild(element);
            else target.appendChild(element);
        }
    },

    updateClock() {
        const clock = document.getElementById('phoneClock');
        if (!clock) return;
        const now = new Date();
        clock.textContent = `${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`;
    },

    setView(view) {
        const views = {
            controls: this.controlView,
            info: this.infoView,
            settings: this.settingsView,
            coin: this.coinView,
            confessions: this.confessionView,
            slots: this.slotView,
            'roulette-loans': this.rouletteLoansView
        };
        Object.entries(views).forEach(([name, element]) => {
            if (element) element.hidden = name !== view;
        });
    },

    openForSubject() {
        this.subjectActive = true;
        this.activeApp = 'controls';
        this.slotMode = null;
        this.homeReturnApp = null;
        this.stage.classList.remove('can-wake');
        if (!this.available) {
            this.available = true;
            document.getElementById('phoneShutdown').hidden = true;
        }
        this.open();
        this.setView('controls');
        this.startEvents();
    },

    openForLobby() {
        if (!this.available) return;
        this.activeApp = 'controls';
        this.returnApp = null;
        this.homeReturnApp = null;
        this.slotMode = null;
        this.updateReturnToGame();
        this.open();
    },

    open() {
        if (!this.available || !this.stage) return;
        if (!this.activeApp) this.activeApp = 'controls';
        const device = document.getElementById('phoneDevice');
        const shouldAnimate = !device.classList.contains('is-open');
        if (shouldAnimate && (this.homePresses > 0 || this.crackPresses > 0)) {
            this.homePresses = 0;
            this.crackPresses = 0;
            const notification = document.getElementById('phoneNotification');
            if (notification) {
                window.clearTimeout(this.notificationTimer);
                this.notificationTimer = null;
                notification.classList.remove('is-visible');
                notification.textContent = '';
            }
            if (this.subjectActive) this.startEvents();
        }
        this.stage.classList.remove('can-wake');
        this.stage.classList.add('is-phone-open');
        this.renderCracks();
        if (shouldAnimate) {
            device.classList.remove('is-open');
            void device.offsetWidth;
        }
        device.classList.add('is-open');
        device.setAttribute('aria-hidden', 'false');
        this.setView(this.activeApp);
    },

    wakeOrDismiss() {
        if (this.homePresses >= 100 &&
            this.stage && this.stage.classList.contains('is-phone-open')) {
            this.close();
            return;
        }
        this.open();
    },

    openApp(name) {
        if (name !== 'info') this.returnApp = null;
        this.activeApp = name;
        this.open();
    },

    openSettings() {
        if (!this.available) {
            this.available = true;
            const shutdown = document.getElementById('phoneShutdown');
            if (shutdown) shutdown.hidden = true;
        }
        if (this.activeApp !== 'settings') this.returnApp = this.activeApp || 'controls';
        this.activeApp = 'settings';
        this.setView('settings');
        this.open();
    },

    openSlot(mode) {
        this.slotMode = mode;
        this.returnApp = null;
        this.homeReturnApp = null;
        this.activeApp = 'slots';
        const rewardMode = mode === 'reward';
        document.getElementById('phoneSlotKicker').textContent =
            rewardMode ? 'CLASSIC MODE' : 'OPENSIGHT CASINO';
        document.getElementById('phoneSlotTitle').textContent =
            rewardMode ? 'Lucky Draw' : 'Slot Machine';
        document.getElementById('phoneSlotCaption').textContent = rewardMode
            ? 'Match three symbols to win a round reward.'
            : 'Spin the reels and see what you get.';
        const guide = document.getElementById('phoneSlotGuide');
        guide.hidden = !rewardMode;
        guide.open = false;
        document.getElementById('casinoAppSkip').hidden = !rewardMode;
        if (rewardMode) {
            const botResults = document.getElementById('casinoAppBotResults');
            botResults.hidden = true;
            botResults.replaceChildren();
        }
        this.open();
    },

    openLuckyDraw() {
        this.openSlot('reward');
    },

    openCasinoSlot() {
        this.openSlot('casino');
    },

    openRouletteLoans() {
        if (!this.available || !window.Roulette) return;
        this.activeApp = 'roulette-loans';
        this.returnApp = null;
        this.homeReturnApp = null;
        if (!this.rouletteCall || ['ended', 'failed', 'cancelled'].includes(this.rouletteCall.status)) {
            this.rouletteCall = null;
            this.roulettePhoneTab = 'contacts';
            this.rouletteSelectedLender = '';
            const search = document.getElementById('phoneRouletteSearchInput');
            if (search) {
                search.value = '';
                search.hidden = true;
            }
        }
        this.renderRouletteLoans();
        this.open();
    },

    renderRouletteLoans() {
        const roulette = window.Roulette;
        const contacts = document.getElementById('phoneRouletteContacts');
        const details = document.getElementById('phoneRouletteLoanDetails');
        const callPanel = document.getElementById('phoneRouletteCallPanel');
        const home = document.getElementById('phoneRouletteHome');
        const contactsPane = document.getElementById('phoneRouletteContactsPane');
        const recentsPane = document.getElementById('phoneRouletteRecentsPane');
        const ledgerPane = document.getElementById('phoneRouletteLedgerPane');
        const list = document.getElementById('phoneRouletteLoanList');
        const recentList = document.getElementById('phoneRouletteRecentList');
        if (!roulette || !contacts || !details || !callPanel || !home ||
            !contactsPane || !recentsPane || !ledgerPane || !list || !recentList) return;

        const inCall = !!this.rouletteCall;
        home.hidden = inCall;
        callPanel.hidden = !inCall;
        document.getElementById('phoneRouletteWallet').textContent =
            `Wallet: ${roulette.myState.balance.toLocaleString()} credits`;

        const panes = {
            contacts: contactsPane,
            recents: recentsPane,
            loans: ledgerPane
        };
        Object.entries(panes).forEach(([tab, pane]) => {
            pane.hidden = inCall || tab !== this.roulettePhoneTab;
        });
        document.querySelectorAll('[data-roulette-phone-tab]').forEach(button => {
            const selected = button.dataset.roulettePhoneTab === this.roulettePhoneTab;
            button.classList.toggle('is-selected', selected);
            if (selected) button.setAttribute('aria-current', 'page');
            else button.removeAttribute('aria-current');
        });
        const selectedLender = roulette.LOANS[this.rouletteSelectedLender];
        document.getElementById('phoneRoulettePageTitle').textContent =
            this.roulettePhoneTab === 'contacts' && selectedLender ? selectedLender.label
                : this.roulettePhoneTab === 'recents' ? 'Recents'
                : this.roulettePhoneTab === 'loans' ? 'Loans' : 'Contacts';
        const searchButton = document.querySelector('.phone-roulette-search');
        const searchInput = document.getElementById('phoneRouletteSearchInput');
        if (searchButton) {
            searchButton.hidden = this.roulettePhoneTab !== 'contacts' || !!selectedLender;
        }
        if (this.roulettePhoneTab !== 'contacts' && searchInput) {
            searchInput.hidden = true;
            searchInput.value = '';
        } else if (selectedLender) {
            searchInput.hidden = true;
        }

        const query = searchInput.value.trim().toLocaleLowerCase('en-US');
        let visibleContacts = 0;
        contacts.replaceChildren();
        Object.entries(roulette.LOANS).forEach(([key, lender]) => {
            const searchableText = `${lender.label} ${lender.benefit} ${lender.amount} ${lender.repayment}`.toLocaleLowerCase('en-US');
            if (query && !searchableText.includes(query)) return;
            visibleContacts += 1;
            const called = roulette.myState.loanedLenders.includes(key);
            const row = document.createElement('article');
            row.className = `phone-roulette-contact${this.rouletteSelectedLender === key ? ' is-selected' : ''}`;
            const select = document.createElement('button');
            select.type = 'button';
            select.className = 'phone-roulette-contact-select';
            select.setAttribute('aria-pressed', String(this.rouletteSelectedLender === key));
            const avatar = document.createElement('span');
            avatar.className = `phone-roulette-contact-avatar is-${key}`;
            avatar.textContent = lender.label.split(/\s+/).map(part => part[0]).join('').slice(0, 2);
            const info = document.createElement('span');
            info.className = 'phone-roulette-contact-info';
            const name = document.createElement('strong');
            name.textContent = lender.label;
            const summary = document.createElement('small');
            summary.textContent = lender.noRepayment
                ? `${lender.amount.toLocaleString()} free credits · no repayment${called ? ' · Called this round' : ''}`
                : `${lender.amount.toLocaleString()} credit advance · repay ${lender.repayment.toLocaleString()}${called ? ' · Called this round' : ''}`;
            info.append(name, summary);
            select.append(avatar, info);
            select.addEventListener('click', () => this.selectRouletteLender(key));
            const callButton = document.createElement('button');
            callButton.type = 'button';
            callButton.className = 'phone-roulette-contact-call';
            callButton.disabled = called || !roulette.canBorrow();
            callButton.setAttribute('aria-label', `Call ${lender.label}`);
            callButton.title = called ? 'Already called this round' : `Call ${lender.label}`;
            callButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.4 19.4 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.5 2.7a2 2 0 0 1-.6 1.9L7.7 9.6a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 1.9-.6l2.7.5a2 2 0 0 1 1.7 2.7z"></path></svg>';
            callButton.addEventListener('click', () => this.callRouletteLenderFor(key));
            row.append(select, callButton);
            contacts.appendChild(row);
        });
        document.getElementById('phoneRouletteContactCount').textContent =
            `${visibleContacts} ${visibleContacts === 1 ? 'contact' : 'contacts'}`;
        const selectedMatchesQuery = !!selectedLender &&
            (!query || `${selectedLender.label} ${selectedLender.benefit} ${selectedLender.amount} ${selectedLender.repayment}`
                .toLocaleLowerCase('en-US').includes(query));
        const showContactDetails = this.roulettePhoneTab === 'contacts' && selectedMatchesQuery;
        contacts.hidden = showContactDetails;
        document.getElementById('phoneRouletteLendersHeading').hidden = showContactDetails;
        document.getElementById('phoneRouletteNoContacts').hidden =
            visibleContacts > 0 || showContactDetails;

        if (this.rouletteSelectedLender && roulette.LOANS[this.rouletteSelectedLender]) {
            const lender = roulette.LOANS[this.rouletteSelectedLender];
            const called = roulette.myState.loanedLenders.includes(this.rouletteSelectedLender);
            document.getElementById('phoneRouletteLenderName').textContent = lender.label;
            document.getElementById('phoneRouletteLenderBenefit').textContent = lender.benefit;
            document.getElementById('phoneRouletteLoanTerms').textContent =
                lender.noRepayment
                    ? `Watch the sponsored wall ad to receive ${lender.amount.toLocaleString()} free credits. No repayment required.`
                    : room.rouletteRepaymentEnabled
                    ? `Repay ${lender.repayment.toLocaleString()} credits by Roulette round ${roulette.state.round + 5}. If you miss it, another lender can help cover the overdue balance.`
                    : `Repay ${lender.repayment.toLocaleString()} credits from future winnings. There is no fixed deadline.`;
            const callButton = document.getElementById('phoneRouletteCallButton');
            callButton.disabled = called || !roulette.canBorrow();
            callButton.setAttribute('aria-label', lender.noRepayment ? 'Call Admin for a free bonus' : `Call ${lender.label}`);
            callButton.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.4 19.4 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.5 2.7a2 2 0 0 1-.6 1.9L7.7 9.6a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 1.9-.6l2.7.5a2 2 0 0 1 1.7 2.7z"></path></svg>${called ? 'Already called' : lender.noRepayment ? 'Watch ad for bonus' : 'Call lender'}`;
        }
        details.hidden = !showContactDetails;

        list.replaceChildren();
        if (roulette.myState.loans.length === 0) {
            document.getElementById('phoneRouletteNoLoans').hidden = false;
        } else {
            document.getElementById('phoneRouletteNoLoans').hidden = true;
            roulette.myState.loans.forEach(loan => {
                const item = document.createElement('li');
                const lender = roulette.LOANS[loan.lender];
                const due = loan.dueRound === null
                    ? 'No fixed due date'
                    : loan.overdue ? `Overdue since round ${loan.dueRound}` : `Due by round ${loan.dueRound}`;
                item.textContent = `${lender ? lender.label : 'Lender'} · ${loan.remaining.toLocaleString()} credits · ${due}`;
                list.appendChild(item);
            });
        }

        recentList.replaceChildren();
        document.getElementById('phoneRouletteNoRecent').hidden = this.rouletteCallHistory.length > 0;
        this.rouletteCallHistory.forEach(record => {
            const row = document.createElement('article');
            row.className = 'phone-roulette-history-row';
            const avatar = document.createElement('span');
            const lender = roulette.LOANS[record.lender];
            avatar.className = `phone-roulette-contact-avatar is-${record.lender}`;
            avatar.textContent = lender ? lender.label.split(/\s+/).map(part => part[0]).join('').slice(0, 2) : '?';
            const info = document.createElement('span');
            info.className = 'phone-roulette-contact-info';
            const name = document.createElement('strong');
            name.textContent = lender ? lender.label : 'Unknown lender';
            const summary = document.createElement('small');
            const callState = ['ended', 'cancelled'].includes(record.status) ? 'Outgoing call'
                : record.status === 'failed' ? 'Call not completed' : 'Calling';
            summary.textContent = `${callState} · ${new Date(record.timestamp).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
            info.append(name, summary);
            row.append(avatar, info);
            recentList.appendChild(row);
        });

        if (inCall) {
            const lender = roulette.LOANS[this.rouletteCall.lender];
            const wallAdActive = this.rouletteCall.status === 'wall-ad';
            document.getElementById('phoneRouletteCallContent').hidden = wallAdActive;
            document.getElementById('phoneRouletteWallAd').hidden = !wallAdActive;
            document.getElementById('phoneRouletteCallName').textContent = lender ? lender.label : 'Unknown lender';
            document.getElementById('phoneRouletteCallStatus').textContent = this.rouletteCall.message || 'Calling…';
            const ended = ['ended', 'failed', 'cancelled'].includes(this.rouletteCall.status);
            document.getElementById('phoneRouletteCallKicker').textContent =
                ended ? 'Call finished' : this.rouletteCall.status === 'answered' ? 'Connected' : 'Outgoing call';
            document.getElementById('phoneRouletteCallEnded').hidden = !ended;
            document.getElementById('phoneRouletteHangup').hidden = ended || wallAdActive;
            document.getElementById('phoneRouletteCallAvatar').textContent = lender
                ? lender.label.split(/\s+/).map(part => part[0]).join('').slice(0, 2)
                : '?';
            document.getElementById('phoneRouletteCallAvatar').classList.toggle(
                'is-friend', this.rouletteCall.lender === 'friend'
            );
            document.getElementById('phoneRouletteCallAvatar').classList.toggle(
                'is-mafia', this.rouletteCall.lender === 'mafia'
            );
            document.getElementById('phoneRouletteCallAvatar').classList.toggle(
                'is-ringing', this.rouletteCall.status === 'ringing' || this.rouletteCall.status === 'dialing'
            );
            document.getElementById('phoneRouletteCallReturn').hidden = !ended;
        }
    },

    setRoulettePhoneTab(tab) {
        if (!['recents', 'contacts', 'loans'].includes(tab)) return;
        this.roulettePhoneTab = tab;
        this.renderRouletteLoans();
    },

    toggleRouletteSearch() {
        const search = document.getElementById('phoneRouletteSearchInput');
        if (!search) return;
        this.roulettePhoneTab = 'contacts';
        search.hidden = !search.hidden;
        if (search.hidden) {
            search.value = '';
            this.renderRouletteLoans();
        } else {
            search.focus();
        }
    },

    selectRouletteLender(lender) {
        if (!window.Roulette || !Object.prototype.hasOwnProperty.call(Roulette.LOANS, lender)) return;
        this.rouletteSelectedLender = lender;
        this.roulettePhoneTab = 'contacts';
        this.renderRouletteLoans();
    },

    clearRouletteLender() {
        this.rouletteSelectedLender = '';
        const search = document.getElementById('phoneRouletteSearchInput');
        if (search) {
            search.value = '';
            search.hidden = true;
        }
        this.renderRouletteLoans();
    },

    callRouletteLender() {
        if (!this.rouletteSelectedLender || !window.Roulette) return;
        Roulette.startLoanCall(this.rouletteSelectedLender);
    },

    callRouletteLenderFor(lender) {
        this.selectRouletteLender(lender);
        this.callRouletteLender();
    },

    updateRouletteCallHistory(call) {
        let record = this.activeRouletteCallRecord;
        if (!record || record.lender !== call.lender || call.status === 'dialing') {
            record = {
                lender: call.lender,
                status: call.status,
                timestamp: Date.now()
            };
            this.rouletteCallHistory.unshift(record);
            this.rouletteCallHistory = this.rouletteCallHistory.slice(0, 20);
            this.activeRouletteCallRecord = record;
        }
        record.status = call.status;
        record.timestamp = Date.now();
        if (['ended', 'failed', 'cancelled'].includes(call.status)) {
            this.activeRouletteCallRecord = null;
        }
    },

    showRouletteCallStatus(call) {
        if (!call || !['dialing', 'ringing', 'answered', 'wall-ad', 'ended', 'failed', 'cancelled'].includes(call.status)) return;
        const lender = Object.prototype.hasOwnProperty.call(Roulette.LOANS, call.lender)
            ? call.lender
            : this.rouletteSelectedLender;
        const callStatus = { ...call, lender };
        this.updateRouletteCallHistory(callStatus);
        this.rouletteCall = {
            ...callStatus
        };
        this.rouletteSelectedLender = this.rouletteCall.lender;
        this.activeApp = 'roulette-loans';
        this.open();
        this.renderRouletteLoans();
    },

    endRouletteCall() {
        if (!this.rouletteCall ||
            !['dialing', 'ringing', 'answered'].includes(this.rouletteCall.status) ||
            !window.Roulette) return;
        Roulette.sendRequest({ type: 'ROULETTE_CANCEL_LOAN_CALL' });
    },

    returnFromRouletteCall() {
        this.rouletteCall = null;
        this.roulettePhoneTab = 'contacts';
        this.renderRouletteLoans();
    },

    spinSlot() {
        if (this.slotMode === 'reward' && window.Gambling) {
            Gambling.requestSpin();
        } else if (this.slotMode === 'casino' && window.CasinoSlot) {
            CasinoSlot.spin();
        }
    },

    openCoinApp(phase) {
        this.returnApp = null;
        this.homeReturnApp = null;
        this.activeApp = 'coin';
        this.showCoinPhase(phase);
        const isSubject = typeof net !== 'undefined' && net.myName === coinState.subject;
        if (!isSubject && phase !== 'flip' && phase !== 'reputation') {
            this.homeReturnApp = 'coin';
            this.activeApp = 'controls';
            this.updateReturnToGame();
            this.setView('controls');
        } else {
            this.homeReturnApp = null;
            this.updateReturnToGame();
        }
        this.open();
    },

    showCoinPhase(phase) {
        this.activeApp = 'coin';
        this.coinPhase = phase;
        const panels = {
            target: 'phoneCoinTargetPanel',
            side: 'phoneCoinSidePanel',
            flip: 'phoneCoinFlipPanel',
            reputation: 'phoneCoinReputationPanel'
        };
        Object.values(panels).forEach(id => {
            const panel = document.getElementById(id);
            if (panel) panel.hidden = id !== panels[phase];
        });
        this.setView('coin');
        this.open();
    },

    openConfessionApp() {
        this.returnApp = null;
        this.homeReturnApp = null;
        this.activeApp = 'confessions';
        this.updateReturnToGame();
        this.setView('confessions');
        this.open();
    },

    close() {
        const device = document.getElementById('phoneDevice');
        if (!device || !this.stage) return;
        this.dismissSelfie();
        device.classList.remove('is-open');
        device.setAttribute('aria-hidden', 'true');
        this.stage.classList.remove('is-phone-open');
        this.renderCracks();
        const resumeApp = this.homeReturnApp;
        const canWake = this.subjectActive || this.activeApp === 'coin' ||
            this.activeApp === 'confessions' || resumeApp === 'coin' ||
            resumeApp === 'confessions' || resumeApp === 'slots';
        this.stage.classList.toggle('can-wake', canWake);
        if (resumeApp && canWake) {
            this.activeApp = resumeApp;
            this.homeReturnApp = null;
        } else if (!canWake) {
            this.activeApp = null;
            this.returnApp = null;
            this.slotMode = null;
            this.homeReturnApp = null;
        }
    },

    dismiss() {
        if (this.activeApp === 'slots' && this.slotMode === 'reward' && window.Gambling) {
            Gambling.skip();
            return;
        }
        if (this.activeApp === 'slots' && this.slotMode === 'casino' && window.CasinoSlot) {
            CasinoSlot.close();
            return;
        }
        this.close();
    },

    stopEvents() {
        this.subjectActive = false;
        window.clearInterval(this.eventTimer);
        window.clearTimeout(this.shutdownTimer);
        this.eventTimer = null;
        this.shutdownTimer = null;
        if (this.stage) this.stage.classList.remove('can-wake');
    },

    startEvents() {
        window.clearInterval(this.eventTimer);
        if (this.homePresses >= 100) return;
        this.eventTimer = window.setInterval(() => {
            if (!this.subjectActive || !this.available || Math.random() > 0.12) return;
            this.randomEvent();
        }, 18000);
    },

    randomEvent() {
        const events = [
            () => {
                const names = typeof room !== 'undefined' && Array.isArray(room.players)
                    ? room.players.filter(name => name && name !== (typeof net !== 'undefined' ? net.myName : ''))
                    : [];
                const caller = names.length ? names[Math.floor(Math.random() * names.length)] : 'Unknown Number';
                this.notify(`Incoming call: ${caller}. They have nothing important to say.`);
            },
            () => this.notify('Notification: You have 0 unread homework assignments. Suspicious.'),
            () => this.glitch(),
            () => this.notify('Control Center could not connect to your toaster.'),
            () => this.freeze()
        ];
        events[Math.floor(Math.random() * events.length)]();
    },

    pressControl(button) {
        if (!this.available) return;
        const control = button.dataset.phoneControl;
        const names = {
            wifi: 'Wi-Fi',
            bluetooth: 'Bluetooth',
            airplane: 'Airplane mode',
            flashlight: 'Flashlight',
            dnd: 'Do Not Disturb',
            rotation: 'Rotation lock'
        };
        const name = names[control];
        if (!name) return;
        const enabled = button.getAttribute('aria-pressed') !== 'true';
        button.setAttribute('aria-pressed', String(enabled));
        button.classList.toggle('is-on', enabled);

        const screen = document.querySelector('.phone-screen');
        if (control === 'flashlight') screen.classList.toggle('is-flashlight', enabled);
        if (control === 'wifi') {
            this.wifiEnabled = enabled;
            if (this.airplaneMode && this.wirelessBeforeAirplane) {
                this.wirelessBeforeAirplane.wifi = enabled;
            }
        }
        if (control === 'bluetooth') {
            this.bluetoothEnabled = enabled;
            if (this.airplaneMode && this.wirelessBeforeAirplane) {
                this.wirelessBeforeAirplane.bluetooth = enabled;
            }
        }
        if (control === 'airplane' && enabled) {
            this.wirelessBeforeAirplane = {
                wifi: this.wifiEnabled,
                bluetooth: this.bluetoothEnabled
            };
            this.wifiEnabled = false;
            this.bluetoothEnabled = false;
            this.setControlState('wifi', false);
            this.setControlState('bluetooth', false);
        } else if (control === 'airplane' && this.wirelessBeforeAirplane) {
            this.wifiEnabled = this.wirelessBeforeAirplane.wifi;
            this.bluetoothEnabled = this.wirelessBeforeAirplane.bluetooth;
            this.wirelessBeforeAirplane = null;
            this.setControlState('wifi', this.wifiEnabled);
            this.setControlState('bluetooth', this.bluetoothEnabled);
        }
        if (control === 'airplane') {
            this.airplaneMode = enabled;
        }
        if (control === 'dnd') this.doNotDisturb = enabled;
        if (control === 'rotation') document.getElementById('phoneDevice').classList.toggle('is-rotation-locked', enabled);
        if (control === 'wifi' || control === 'bluetooth' || control === 'airplane') {
            this.updateConnectivityVisuals();
        }

        this.notify(`${name} ${enabled ? 'on' : 'off'}.`, true);
        this.hapticFallback();
    },

    setControlState(control, enabled) {
        const button = document.querySelector(`[data-phone-control="${control}"]`);
        if (!button) return;
        button.setAttribute('aria-pressed', String(enabled));
        button.classList.toggle('is-on', enabled);
    },

    updateConnectivityVisuals() {
        const device = document.getElementById('phoneDevice');
        if (device) {
            device.classList.toggle('is-wifi-on', this.wifiEnabled);
            device.classList.toggle('is-bluetooth-on', this.bluetoothEnabled);
            device.classList.toggle('is-airplane-mode', this.airplaneMode);
        }
        this.updateStatusIcons();
    },

    refreshScreenControls(screenId) {
        const activeScreen = screenId || (document.querySelector('.screen.active') || {}).id;
        const inBasicLobby = activeScreen === 'scrLobby';
        const infoButton = document.querySelector('.phone-info-button');
        const leaveButton = document.getElementById('phoneSettingsLeave');
        if (infoButton) infoButton.hidden = !inBasicLobby;
        if (leaveButton) leaveButton.hidden = !activeScreen ||
            ['scrMenu', 'scrJoin', 'scrLobby'].includes(activeScreen);
        if (!inBasicLobby && this.activeApp === 'info') {
            this.activeApp = 'controls';
            this.returnApp = null;
            this.setView('controls');
        }
    },

    showSelfie() {
        if (!this.available || this.homePresses >= 100 ||
            !this.stage || !this.stage.classList.contains('is-phone-open')) return false;
        const view = document.getElementById('phoneSelfieView');
        if (!view) return false;
        window.clearTimeout(this.selfieTimer);
        view.hidden = false;
        if (window.Sound && typeof window.Sound.playEffect === 'function') {
            window.Sound.playEffect('photo');
        }
        this.selfieTimer = window.setTimeout(() => this.dismissSelfie(), 3000);
        return true;
    },

    dismissSelfie() {
        window.clearTimeout(this.selfieTimer);
        this.selfieTimer = null;
        const view = document.getElementById('phoneSelfieView');
        if (view) view.hidden = true;
    },

    updateStatusIcons() {
        const icons = document.getElementById('phoneStatusIcons');
        if (!icons) return;
        const visible = {
            airplane: this.airplaneMode,
            wifi: this.wifiEnabled,
            bluetooth: this.bluetoothEnabled,
            cellular: !this.airplaneMode,
            battery: true
        };
        icons.querySelectorAll('[data-status-icon]').forEach(icon => {
            icon.hidden = !visible[icon.dataset.statusIcon];
        });
    },

    adjustSlider(slider, name) {
        if (!this.available) return;
        const level = Number(slider.value) / 100;
        const device = document.getElementById('phoneDevice');
        if (name === 'brightness') {
            this.applyBrightness(level);
        } else if (typeof window.setGameVolume === 'function') {
            window.setGameVolume(level);
        } else if (typeof Sound !== 'undefined' && typeof Sound.setVolume === 'function') {
            Sound.setVolume(level);
        }
        const vibrated = window.Vibrations && window.Vibrations.phoneSlider(level);
        if (!vibrated) {
            Animations.replay(device, 'is-shaking');
        }
    },

    applyBrightness(level) {
        const screen = document.querySelector('.phone-screen');
        if (screen) screen.style.filter = `brightness(${0.7 + level * 0.75})`;
    },

    hapticFallback() {
        if (window.Vibrations && window.Vibrations.isSupported()) {
            window.Vibrations.phoneSlider(0.35);
            return;
        }
        const device = document.getElementById('phoneDevice');
        Animations.replay(device, 'is-shaking');
    },

    getHelpContext(overrides = {}) {
        const modeSelect = document.getElementById('lobbyModeSelect');
        const categorySelect = document.getElementById('lobbyCategorySelect');
        const lobby = document.getElementById('scrLobby');
        const lobbyIsActive = lobby && lobby.classList.contains('active');
        const gameRoom = typeof room !== 'undefined' ? room : null;
        const mode = overrides.mode || (lobbyIsActive && modeSelect
            ? modeSelect.value
            : gameRoom && gameRoom.gameMode) || 'classic';
        const coinModeType = overrides.coinModeType ||
            (gameRoom && gameRoom.coinModeConfig && gameRoom.coinModeConfig.type) ||
            'coinToss';
        const defaultCategory = mode === 'classic' ? 'Party' : 'classic';
        const roomCategory = !gameRoom ? defaultCategory
            : mode === 'coin'
                ? coinModeType === 'reputation' ? gameRoom.currentCategory : gameRoom.coinCategory
                : mode === 'casino' ? gameRoom.casinoCategory
                    : mode === 'openbox' && gameRoom.openboxConfig
                        ? gameRoom.openboxConfig.category
                        : gameRoom.currentCategory;
        const categoryValues = {
            classic: CLASSIC_CATEGORY_DEFINITIONS.map(({ value }) => value),
            coin: coinModeType === 'reputation'
                ? CoinMode.getReputationCategories()
                : ['Party', 'Spicy', 'Deep'],
            casino: ['slots', 'blackjack', 'roulette'],
            confessions: ['classic', 'trouble', 'deep', 'trash', 'nsfw'],
            reputation: ['classic', 'trouble', 'deep', 'trash', 'nsfw'],
            openbox: ['classic', 'spicy', 'deep', 'nsfw']
        };
        const lobbyCategory = lobbyIsActive && categorySelect &&
            categoryValues[mode] && categoryValues[mode].includes(categorySelect.value)
            ? categorySelect.value
            : roomCategory;
        const category = overrides.category || lobbyCategory || defaultCategory;
        const modeNames = {
            classic: 'Classic',
            coin: 'Spotlight',
            casino: 'Casino',
            openbox: 'Openbox',
            confessions: 'Confessions',
            reputation: 'Reputation'
        };
        const categoryNames = {
            classic: CLASSIC_CATEGORY_NAMES,
            coin: coinModeType === 'reputation'
                ? Object.fromEntries(CoinMode.getReputationCategories()
                    .map(category => [category, getSocialCategoryLabel(category)]))
                : { Party: 'Party', Spicy: 'Spicy', Deep: 'Deep' },
            casino: { slots: 'Slot Machine', blackjack: 'Blackjack' },
            confessions: { classic: 'Classic', trouble: 'Trouble', deep: 'Deep', trash: 'Trash', nsfw: 'NSFW (18+)' },
            reputation: { classic: 'Classic', trouble: 'Trouble', deep: 'Deep', trash: 'Trash', nsfw: 'NSFW (18+)' },
            openbox: { classic: 'Classic', spicy: 'Spicy', deep: 'Deep', nsfw: 'NSFW (18+)' }
        };
        return Object.assign({
            mode,
            coinModeType,
            category,
            modeName: modeNames[mode] || 'Classic',
            categoryName: (categoryNames[mode] && categoryNames[mode][category]) || category || 'Party'
        }, overrides);
    },

    showLobbyHelp(kind, overrides = {}) {
        if (!this.isBasicLobbyActive()) return false;
        const context = this.getHelpContext(overrides);
        context.kind = kind;
        this.showInfo(context);
    },

    isBasicLobbyActive() {
        const activeScreen = document.querySelector('.screen.notebook-transition-incoming.active')
            || document.querySelector('.screen.active');
        return !!(activeScreen && activeScreen.id === 'scrLobby');
    },

    showInfo(context) {
        if (!this.available || !this.isBasicLobbyActive()) return false;
        const resolved = context && context.modeName ? context : this.getHelpContext(context || {});
        this.returnApp = this.activeApp === 'info' ? this.returnApp : this.activeApp;
        const modeRules = {
            classic: 'Everyone except the current subject writes an answer to the prompt. The subject reveals the cards and picks a favorite; the room can vote when that option is enabled.',
            coin: resolved.coinModeType === 'reputation'
                ? 'Everyone sees the same question and privately votes on their Spotlight phone for one other player; you cannot vote for yourself. Votes stay hidden until voting ends, then the distribution is revealed. Each vote gives 1 point to the player selected.'
                : 'The subject secretly chooses Heads or Tails, then picks a target. The coin starts flipping automatically on every phone as soon as the target is picked; a matching side protects the answer, while the other side reveals it.',
            casino: resolved.category === 'blackjack'
                ? 'Join the table, receive two cards, then hit or stand. The closest hand to 21 wins; going over 21 busts.'
                : 'Open the Slot Machine app on this phone and spin as many times as you like. Matching symbols are a jackpot. No bot or second player is needed.',
            confessions: 'Everyone gets the same question, chooses another player to write about, and submits an anonymous response. Each response is played in shuffled order to every player except its writer; viewers guess the writer and subject. Each correct guess is worth 1 point, and the reveal shows who wrote what and who guessed correctly.',
            reputation: 'Everyone sees the same question and privately votes for one other player; you cannot vote for yourself. Votes stay hidden until voting ends, then the distribution is revealed. Each vote gives 1 point to the player selected.',
            openbox: 'True/False: one subject writes a question or statement and marks its truth; correct predictions and each player fooled earn 1 point. Open Answer: correct predictions earn 1 point, and an answer author earns 1 for each other player who chooses their answer. Reveals show who voted for each answer.'
        };
        const modeAnswer = modeRules[resolved.mode] || modeRules.classic;
        const categoryMode = resolved.mode === 'coin' && resolved.coinModeType === 'reputation'
            ? 'reputation'
            : resolved.mode;
        const categoryAnswer = (LOBBY_CATEGORY_DESCRIPTIONS[categoryMode] || {})[resolved.category]
            || `${resolved.categoryName} prompts for ${resolved.modeName}.`;
        const kind = resolved.kind || 'overview';
        const answer = kind === 'mode'
            ? modeAnswer
            : kind === 'category'
                ? categoryAnswer
                : `${modeAnswer}\n\n${categoryAnswer}`;
        const openingQuestion = kind === 'mode'
            ? `Explain ${resolved.modeName}`
            : kind === 'category'
                ? `Explain ${resolved.categoryName} in ${resolved.modeName}`
                : `Quick guide to ${resolved.modeName}`;

        this.infoContext = {
            ...resolved,
            kind,
            answer,
            modeRules: modeAnswer,
            categoryRules: categoryAnswer
        };
        this.selectedSuggestion = '';
        this.infoHistory = [];
        document.getElementById('phoneGeminiWelcome').hidden = false;
        document.getElementById('phoneGeminiResponse').hidden = true;
        document.getElementById('phoneGeminiResponse').replaceChildren();
        this.setGeminiProfile();
        this.renderSuggestions();
        const input = document.getElementById('phoneInfoInput');
        if (input) input.value = '';
        this.openApp('info');
        this.addInfoTurn(openingQuestion, this.varyInfoAnswer(answer));
    },

    pickInfoVariant(variants) {
        return variants[Math.floor(Math.random() * variants.length)];
    },

    varyInfoAnswer(answer) {
        const endings = [
            '',
            "\n\nThat's the gist.",
            '\n\nWant more detail? Ask about turns, points, or bots.'
        ];
        return `${answer}${this.pickInfoVariant(endings)}`;
    },

    renderSuggestions() {
        const context = this.infoContext || this.getHelpContext();
        const label = context.kind === 'mode' ? context.modeName : context.categoryName;
        const suggestions = [
            { icon: '✧', text: `How do I play ${label}?` },
            { icon: '♙', text: `What happens in ${context.modeName}?` },
            { icon: '♧', text: `Explain the ${context.categoryName} rules` }
        ];
        const container = document.getElementById('phoneSuggestions');
        if (!container) return;
        container.replaceChildren(...suggestions.map(({ icon, text }) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'phone-suggestion';
            const mark = document.createElement('span');
            mark.className = 'phone-suggestion-mark';
            mark.setAttribute('aria-hidden', 'true');
            mark.textContent = icon;
            const label = document.createElement('span');
            label.textContent = text;
            button.dataset.prompt = text;
            button.setAttribute('aria-pressed', String(text === this.selectedSuggestion));
            if (text === this.selectedSuggestion) button.classList.add('is-selected');
            button.append(mark, label);
            button.addEventListener('click', () => this.selectSuggestion(text));
            return button;
        }));
    },

    addInfoTurn(question, answer) {
        this.infoHistory.push({ question, answer });
        const response = document.getElementById('phoneGeminiResponse');
        if (!response) return;
        const turn = document.createElement('div');
        turn.className = 'phone-chat-turn';
        const questionElement = document.createElement('p');
        questionElement.className = 'phone-chat-question';
        questionElement.textContent = question;
        const answerElement = document.createElement('div');
        answerElement.className = 'phone-chat-answer';
        answerElement.textContent = answer;
        turn.append(questionElement, answerElement);
        response.appendChild(turn);
        response.hidden = false;
        document.getElementById('phoneGeminiWelcome').hidden = true;
        const chat = document.querySelector('.phone-chat-scroll');
        if (chat) chat.scrollTop = chat.scrollHeight;
    },

    updateSuggestionSelection() {
        const container = document.getElementById('phoneSuggestions');
        if (!container) return;
        container.querySelectorAll('.phone-suggestion').forEach(button => {
            const selected = button.dataset.prompt === this.selectedSuggestion;
            button.classList.toggle('is-selected', selected);
            button.setAttribute('aria-pressed', String(selected));
        });
    },

    setGeminiProfile() {
        const avatar = document.getElementById('phoneGeminiAvatar');
        if (!avatar) return;
        const nameInput = document.getElementById('menuNameInput');
        const name = (typeof net !== 'undefined' && net.myName) ||
            (nameInput && nameInput.value.trim()) || 'Player';
        const colors = ['#d52f72', '#536fe1', '#e27a36', '#238c7b', '#8b5dc4', '#b24d45'];
        if (!this.profileColor) {
            this.profileColor = colors[Math.floor(Math.random() * colors.length)];
        }
        avatar.textContent = name.trim().charAt(0).toUpperCase() || 'P';
        avatar.style.setProperty('--profile-color', this.profileColor);
        avatar.setAttribute('aria-label', `${name}'s profile`);
    },

    selectSuggestion(phrase) {
        const input = document.getElementById('phoneInfoInput');
        if (!input) return;
        this.selectedSuggestion = phrase;
        this.updateSuggestionSelection();
        input.value = phrase;
        this.askInfo();
    },

    askInfo() {
        const input = document.getElementById('phoneInfoInput');
        const question = input ? input.value.trim() : '';
        if (!question) return;
        if (question !== this.selectedSuggestion) {
            this.selectedSuggestion = '';
            this.updateSuggestionSelection();
        }
        const context = this.infoContext || this.getHelpContext();
        const answer = Math.random() < PHONE_GEMINI_ERROR_CHANCE
            ? this.pickInfoVariant(PHONE_GEMINI_ERROR_MESSAGES)
            : this.varyInfoAnswer(this.answerInfoQuestion(question, context));
        this.addInfoTurn(question, answer);
        if (input) input.value = '';
    },

    answerInfoQuestion(question, context) {
        const lower = question.toLowerCase();
        const modeAnswer = context.modeRules || context.answer;
        const categoryAnswer = context.categoryRules || context.answer;

        if (/\bbots?\b/.test(lower)) {
            if (context.mode === 'confessions') {
                return 'Bots choose another player, submit anonymous responses, and make guesses during the answer reveals. Their submissions are mixed into the same shuffled round.';
            }
            if (context.mode === 'reputation') {
                return 'Bots cast a private vote for another player. Their votes stay hidden with everyone else and count in the final totals and scores.';
            }
            return context.mode === 'casino' && context.category === 'slots'
                ? 'Slots are a solo activity, so bots are optional. If room bots are present, they spin automatically alongside you.'
                : 'Room bots can write and vote in Classic, take turns in Spotlight, and join Blackjack automatically.';
        }
        if (context.mode === 'coin' && /\b(coin|heads?|tails?|flip|target)\b/.test(lower)) {
            return 'The subject secretly chooses Heads or Tails, then picks a target. The coin starts flipping automatically on every phone as soon as the target is picked: the matching side protects the answer, and the other side reveals it.';
        }
        if (context.mode === 'casino' && context.category === 'blackjack' &&
            /\b(blackjack|hit|stand|hand|21|deal)\b/.test(lower)) {
            return 'Join the table and receive two cards. On your turn, Hit to draw or Stand to keep your hand; the closest total to 21 wins without going over.';
        }
        if (context.mode === 'casino' && context.category === 'slots' &&
            /\b(slot|spin|reel|jackpot|symbol)\b/.test(lower)) {
            return 'Open the Slot Machine app on the phone and spin as often as you like. Three matching symbols make a jackpot.';
        }
        if (/\b(score|scoring|points?|win|winner)\b/.test(lower)) {
            if (context.mode === 'confessions') {
                return 'For each response, you earn 1 point for a correct writer guess and 1 point for a correct subject guess. Guessing both correctly earns 2 points.';
            }
            if (context.mode === 'reputation') {
                return 'Each vote gives 1 point to the player selected. The vote chart and score reveal show the totals after voting closes.';
            }
            if (context.mode === 'openbox') {
                return 'Openbox awards 1 point per scoring event: correct predictions score 1, True/False subjects earn 1 per player fooled, and Open Answer authors earn 1 per other player who chooses their answer. Totals carry across rounds; reveals show who voted for each answer.';
            }
            if (context.mode === 'casino' && context.category === 'blackjack') {
                return 'The winner is the player whose hand is closest to 21 without going over.';
            }
            if (context.mode === 'casino' && context.category === 'slots') {
                return 'Three matching slot symbols make a jackpot.';
            }
            return `${modeAnswer} Follow the on-screen result to see who won the round.`;
        }
        const categoryLabel = String(context.categoryName || '').toLowerCase();
        if (/\b(category|tone|style)\b/.test(lower) || (categoryLabel && lower.includes(categoryLabel))) {
            return categoryAnswer;
        }
        if (/\b(next|after|turn|round|phase)\b/.test(lower)) {
            if (context.mode === 'coin') {
                return 'The subject chooses a secret side first, then picks a target. The coin starts flipping automatically on every phone as soon as the target is picked.';
            }
            if (context.mode === 'casino' && context.category === 'blackjack') {
                return 'Join the table; when it is your turn, use Hit or Stand. The table lead deals the next hand.';
            }
            return modeAnswer;
        }
        if (/\b(subject|vote|voting|write|answer|prompt)\b/.test(lower)) {
            return modeAnswer;
        }
        if (/\b(mode|play|rules|happens)\b/.test(lower)) {
            return modeAnswer;
        }
        return categoryAnswer;
    },

    resetInfo() {
        this.showInfo(this.infoContext || this.getHelpContext());
    },

    showControls() {
        if (!this.available) return;
        const returnApp = this.returnApp;
        this.returnApp = null;
        if (returnApp === 'coin') {
            this.showCoinPhase(this.coinPhase);
            return;
        }
        if (returnApp === 'confessions') {
            this.activeApp = 'confessions';
            this.setView('confessions');
            this.open();
            return;
        }
        if (returnApp === 'info') {
            this.activeApp = 'info';
            this.setView('info');
            this.open();
            return;
        }
        this.activeApp = returnApp === 'slots' && (
            this.slotMode === 'reward' ||
            (window.CasinoSlot && CasinoSlot.active)
        )
            ? 'slots'
            : 'controls';
        this.setView(this.activeApp);
        this.open();
    },

    home() {
        if (!this.available || this.homePresses >= 100) return;
        const previousCrackStage = Math.min(5, Math.floor(this.crackPresses / 20));
        this.homePresses += 1;
        this.crackPresses = this.homePresses === 100 ? 100 : this.crackPresses + 1;
        const crackStage = Math.min(5, Math.floor(this.crackPresses / 20));
        this.renderCracks();
        if (crackStage > previousCrackStage && crackStage < 5) {
            const pitches = [1.12, 0.9, 1.18, 0.84];
            Sound.playEffect('glassCrack', { pitch: pitches[crackStage - 1] });
        }
        this.hapticFallback();
        if (this.homePresses === 100) {
            window.clearInterval(this.eventTimer);
            window.clearTimeout(this.shutdownTimer);
            this.eventTimer = null;
            this.shutdownTimer = null;
            this.dismissSelfie();
            Sound.playEffect('glassBreak');
            this.notify('Screen fully cracked. Still somehow scrolling.');
        }
        if (this.activeApp !== 'controls') {
            const app = this.activeApp === 'info' ? this.returnApp : this.activeApp;
            this.homeReturnApp = app === 'coin' || app === 'confessions' || app === 'slots'
                ? app
                : null;
            this.returnApp = null;
            this.activeApp = 'controls';
            this.updateReturnToGame();
            this.setView('controls');
            this.open();
        }
    },

    updateReturnToGame() {
        const button = document.getElementById('phoneReturnToGame');
        if (!button) return;
        const labels = {
            coin: 'Return to Spotlight',
            confessions: 'Return to Confessions',
            slots: 'Return to Slot Machine'
        };
        button.hidden = !labels[this.homeReturnApp];
        button.textContent = labels[this.homeReturnApp] || '';
    },

    returnToGame() {
        const app = this.homeReturnApp;
        if (app !== 'coin' && app !== 'confessions' && app !== 'slots') return;
        this.homeReturnApp = null;
        this.returnApp = null;
        this.activeApp = app;
        this.updateReturnToGame();
        if (app === 'coin') this.showCoinPhase(this.coinPhase);
        else if (app === 'confessions') this.openConfessionApp();
        else this.open();
    },

    renderCracks() {
        const cracks = document.getElementById('phoneCracks');
        if (!cracks) return;
        const stage = Math.min(5, Math.floor(this.crackPresses / 20));
        cracks.dataset.crackStage = String(stage);
        const isBroken = this.homePresses >= 100;
        const device = document.getElementById('phoneDevice');
        if (device) device.classList.toggle('is-shattered', isBroken);
        if (this.stage) this.stage.classList.toggle('is-broken', isBroken);
        const screen = document.querySelector('.phone-screen');
        if (screen) {
            screen.classList.toggle('is-cracked', this.crackPresses > 0);
            screen.classList.toggle('is-broken', isBroken);
            screen.inert = isBroken;
            if (isBroken) screen.setAttribute('aria-disabled', 'true');
            else screen.removeAttribute('aria-disabled');
        }
        const button = document.getElementById('phoneHomeButton');
        if (button) button.disabled = isBroken;
        const wakeTab = document.getElementById('phoneWakeTab');
        if (wakeTab) {
            const isOpen = this.stage && this.stage.classList.contains('is-phone-open');
            wakeTab.textContent = isBroken && isOpen ? 'PUT AWAY' : 'PHONE';
            wakeTab.setAttribute('aria-label',
                isBroken && isOpen ? 'Put broken phone away' : 'Open your phone');
        }
    },

    notify(message, force) {
        if (this.doNotDisturb && !force) return;
        const notification = document.getElementById('phoneNotification');
        if (!notification) return;
        notification.textContent = message;
        notification.classList.add('is-visible');
        window.clearTimeout(this.notificationTimer);
        this.notificationTimer = window.setTimeout(() => notification.classList.remove('is-visible'), 3000);
    },

    showWallKissNotification(playerName) {
        const name = typeof playerName === 'string' && playerName.trim()
            ? playerName.trim()
            : 'Someone';
        this.notify(`${name} kissed the wall`, true);
        if (!this.stage) return;
        if (this.stage.classList.contains('is-phone-open')) this.close();
        window.clearTimeout(this.notificationPeekTimer);
        this.stage.classList.remove('can-wake', 'is-notification-peek');
        void this.stage.offsetWidth;
        this.stage.classList.add('is-notification-peek');
        this.notificationPeekTimer = window.setTimeout(() => {
            this.stage.classList.remove('is-notification-peek');
            this.notificationPeekTimer = null;
        }, 3000);
    },

    glitch() {
        const screen = document.querySelector('.phone-screen');
        Animations.replay(screen, 'phone-glitch');
        this.notify('Screen glitch. Your imaginary warranty has expired.');
    },

    freeze() {
        const screen = document.querySelector('.phone-screen');
        screen.classList.add('phone-frozen');
        this.notify('Screen frozen. Please wait while it remembers how to be a phone.');
        window.clearTimeout(this.freezeTimer);
        const freezeTimer = window.setTimeout(() => {
            if (this.freezeTimer !== freezeTimer) return;
            screen.classList.remove('phone-frozen');
            this.freezeTimer = null;
        }, 900);
        this.freezeTimer = freezeTimer;
    },

    shutdown() {
        this.available = false;
        this.close();
        document.getElementById('phoneShutdown').hidden = false;
        document.getElementById('phoneDevice').classList.add('is-open');
        document.getElementById('phoneDevice').setAttribute('aria-hidden', 'false');
        this.stage.classList.add('is-phone-open');
    }
};

window.Phone = Phone;
window.leaveNotebook = () => {
    window.close();
    window.setTimeout(() => {
        if (!window.closed) window.alert('Your browser will not let this page close itself. Close the tab to leave.');
    }, 250);
};
Phone.init();
