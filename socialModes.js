// Host-authoritative round coordination for Confessions.
const SocialModes = (() => {
    const MODES = ['confessions'];
    const CATEGORIES = ['classic', 'trouble', 'deep', 'trash', 'nsfw'];
    const MAX_RESPONSE_LENGTH = ConfessionsMode.MAX_RESPONSE_LENGTH;
    let round = null;
    let viewer = {};
    let socialQuestions = {};
    let confessionRevealEntries = [];
    let confessionRevealIndex = 0;

    function isMode(mode) {
        return MODES.includes(mode);
    }

    function setQuestions(data) {
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            throw new Error('Invalid social question file format');
        }
        socialQuestions = { confessions: data };
        if (typeof updateLobbyUI === 'function') updateLobbyUI();
    }

    function handles(type) {
        return [
            'SOCIAL_WAIT', 'SOCIAL_LATE_JOIN', 'SOCIAL_SYNC',
            'CONFESSION_AUTHOR_START', 'CONFESSION_WRITE_START',
            'CONFESSION_SUBJECT', 'CONFESSION_ANSWER', 'CONFESSION_SUBMITTED',
            'CONFESSION_SUBMISSION_PROGRESS', 'CONFESSION_GUESS_START', 'CONFESSION_GUESS',
            'SOCIAL_ROUND_REVEAL'
        ].includes(type);
    }

    function getQuestionPool(mode, category) {
        if (!isMode(mode) || !CATEGORIES.includes(category)) return [];
        const modeQuestions = socialQuestions[mode];
        const questions = modeQuestions && Array.isArray(modeQuestions[category])
            ? modeQuestions[category]
            : [];
        return ConfessionsMode.getQuestionPool(questions);
    }

    function getCategories(mode) {
        if (!isMode(mode)) return [];
        return CATEGORIES.filter(category => getQuestionPool(mode, category).length > 0);
    }

    function getRoundQuestion(mode) {
        const pool = getQuestionPool(mode, room.currentCategory);
        if (pool.length === 0) return null;

        let unused = pool.filter(question => !room.playedQuestions.includes(question));
        if (unused.length === 0) {
            const lastQuestion = room.playedQuestions[room.playedQuestions.length - 1];
            room.playedQuestions = lastQuestion ? [lastQuestion] : [];
            unused = pool.filter(question => !room.playedQuestions.includes(question));
        }
        if (unused.length === 0) unused = pool;
        return unused[Math.floor(Math.random() * unused.length)];
    }

    function clearPhaseTimer() {
        if (roundTimerInterval) clearInterval(roundTimerInterval);
        roundTimerInterval = null;
    }

    function updateTimer(seconds) {
        handleData({ type: 'TIMER_TICK', t: seconds }, null);
        broadcastToAll({ type: 'TIMER_TICK', t: seconds });
    }

    function startPhaseTimer(seconds, onExpire) {
        clearPhaseTimer();
        if (round) round.secondsRemaining = seconds;
        updateTimer(seconds);
        roundTimerInterval = setInterval(() => {
            if (!round || !room.roundActive) {
                clearPhaseTimer();
                return;
            }
            round.secondsRemaining = Math.max(0, round.secondsRemaining - 1);
            updateTimer(round.secondsRemaining);
            if (round.secondsRemaining === 0) {
                clearPhaseTimer();
                onExpire();
            }
        }, 1000);
    }

    function setSharedRound(mode, phase, roundCount) {
        room.gameMode = mode;
        room.roundCount = roundCount;
        room.phase = phase;
        room.roundActive = phase !== 'results';
        viewer.mode = mode;
        viewer.roundCount = roundCount;
    }

    function sendAction(payload) {
        if (net.role === 'host') {
            handleNetwork({ ...payload, player: net.myName }, null);
            return true;
        }
        if (!net.conn || !net.conn.open) {
            showToast('Waiting for the host connection');
            return false;
        }
        try {
            net.conn.send(payload);
            return true;
        } catch (error) {
            console.error('Could not send your game action to the host.', error);
            showToast('Could not send your choice. Please try again.');
            return false;
        }
    }

    function renderPanel(options) {
        $('socialModeTitle').textContent = options.title;
        $('socialModeRound').textContent = options.roundText || '';
        $('socialModePrompt').textContent = options.prompt || '';
        $('socialModeStatus').textContent = options.status || '';
        $('socialModeStatus').hidden = false;
        $('socialModeActions').replaceChildren();
        $('socialModeGuessStep').hidden = true;
        $('socialModeGuessResponseWrap').hidden = true;
        $('socialModePromptLabel').hidden = true;
        $('socialModeResponseWrap').hidden = true;
        $('socialModeResponseWrap').style.display = 'none';
        $('socialModeReveal').hidden = true;
        $('socialModeNextBtn').hidden = true;
        $('socialModeNextBtn').style.display = 'none';
        $('phoneConfessionFooter').hidden = true;
        showScreen('scrSocialMode');
        if (window.Phone) Phone.openConfessionApp();
    }

    function addChoice(label, onClick) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn-secondary';
        button.textContent = label;
        button.addEventListener('click', onClick);
        $('socialModeActions').appendChild(button);
    }

    function getConfessionUi() {
        return {
            setViewer(value) {
                viewer = value;
            },
            setSharedRound,
            renderPanel,
            addChoice,
            sendAction,
            setStatus(message) {
                $('socialModeStatus').textContent = message;
            },
            clearActions() {
                $('socialModeActions').replaceChildren();
            },
            setResponseVisible(visible) {
                $('socialModeResponseWrap').hidden = !visible;
                $('socialModeResponseWrap').style.display = visible ? 'block' : 'none';
            },
            clearResponse() {
                $('socialModeResponse').value = '';
                $('socialModeResponse').maxLength = MAX_RESPONSE_LENGTH;
            },
            getResponse() {
                return $('socialModeResponse').value;
            },
            setSubmitDisabled(disabled) {
                $('socialModeSubmitBtn').disabled = disabled;
            },
            focusResponse() {
                $('socialModeResponse').focus();
            },
            showToast
        };
    }

    function showWait(mode, roundCount, message, phase) {
        const sameRound = viewer.mode === mode && viewer.roundCount === roundCount;
        viewer = {
            mode,
            roundCount,
            phase: 'waiting',
            author: sameRound ? viewer.author : null,
            isAuthor: sameRound && viewer.isAuthor,
            hasVoted: sameRound && viewer.hasVoted
        };
        setSharedRound(mode, phase || 'socialSubject', roundCount);
        renderPanel({
            mode,
            title: 'CONFESSIONS',
            roundText: `Round ${roundCount}`,
            status: message || 'Waiting for the next step...'
        });
    }

    function showConfessionSubject(data) {
        ConfessionsMode.showSubject(data, getConfessionUi());
    }

    function showConfessionWriting(data) {
        ConfessionsMode.showWriting(data, getConfessionUi());
    }

    function submitConfession() {
        ConfessionsMode.submitResponse(viewer, getConfessionUi());
    }

    function showConfessionGuess(data) {
        viewer = {
            mode: 'confessions',
            roundCount: data.roundCount,
            phase: data.isAuthor ? 'waiting' : 'guessing',
            isAuthor: !!data.isAuthor,
            hasVoted: !!data.hasVoted,
            entryIndex: data.entryIndex,
            authorGuess: data.authorGuess || null
        };
        setSharedRound('confessions', 'socialGuessing', data.roundCount);
        if (data.isAuthor) {
            renderPanel({
                mode: 'confessions',
                title: 'CONFESSIONS',
                roundText: `Submission ${data.entryIndex + 1} of ${data.totalEntries}`,
                status: 'The lobby is guessing who wrote your response.'
            });
            return;
        }
        const guessView = ConfessionsMode.getGuessView(data);
        renderPanel({
            mode: 'confessions',
            title: guessView.title,
            roundText: `Submission ${data.entryIndex + 1} of ${data.totalEntries}`,
            prompt: guessView.prompt,
            status: guessView.status
        });
        $('socialModeGuessStep').dataset.step = String(guessView.step);
        $('socialModeGuessStepNumber').textContent = String(guessView.step);
        $('socialModeGuessStepLabel').textContent =
            `STEP ${guessView.step} OF 2 · ${guessView.stepLabel}`;
        $('socialModeGuessStep').hidden = false;
        $('socialModePromptLabel').hidden = false;
        $('socialModeGuessResponse').textContent = guessView.response || '';
        $('socialModeGuessResponseWrap').hidden = false;
        if (data.hasVoted) return;
        if (!data.authorGuess) {
            data.players
                .filter(player => player !== net.myName)
                .forEach(player => addChoice(player, () => {
                    showConfessionGuess({ ...data, authorGuess: player });
                }));
            return;
        }
        (data.subjectPlayers || data.players)
            .filter(player => player !== data.authorGuess)
            .forEach(player => addChoice(player, () => {
            viewer.hasVoted = true;
            $('socialModeStatus').textContent = 'Guesses locked. Waiting for the next submission...';
            $('socialModeActions').replaceChildren();
            if (!sendAction({
                type: 'CONFESSION_GUESS',
                authorGuess: data.authorGuess,
                subjectGuess: player
            })) {
                showConfessionGuess({ ...data, hasVoted: false });
            }
            }));
    }

    function awardPoints(points) {
        Object.entries(points).forEach(([player, value]) => {
            room.scores[player] = (room.scores[player] || 0) + value;
        });
    }

    function getSubmissionCount() {
        return round ? Object.keys(round.submissions).length : 0;
    }

    function maybeStartConfessionGuessing() {
        if (!round || round.mode !== 'confessions' || round.phase !== 'collecting') return;
        if (round.submitters.every(player =>
            Object.prototype.hasOwnProperty.call(round.submissions, player)
        )) {
            startConfessionGuessing();
        }
    }

    function completeConfessionSubmission(author, response) {
        if (!round || round.mode !== 'confessions' || round.phase !== 'collecting' ||
            !round.submitters.includes(author) ||
            Object.prototype.hasOwnProperty.call(round.submissions, author)) return;
        const subject = round.subjects[author];
        round.submissions[author] = {
            author,
            subject,
            response,
            correctAuthorGuessers: [],
            correctSubjectGuessers: []
        };
        const count = getSubmissionCount();
        const total = round.submitters.length;
        const accepted = {
            type: 'CONFESSION_SUBMITTED',
            roundCount: room.roundCount,
            count,
            total
        };
        if (author === net.myName) {
            showWait('confessions', room.roundCount, `${count} of ${total} responses submitted. Waiting for the room.`, 'socialCollecting');
        } else if (!(typeof Bots !== 'undefined' && Bots.isBot(author))) {
            sendToPlayer(author, accepted);
        }
        broadcastToAll({
            type: 'CONFESSION_SUBMISSION_PROGRESS',
            roundCount: room.roundCount,
            count,
            total
        });
        maybeStartConfessionGuessing();
    }

    function beginConfessionWriting(author, subject) {
        if (!round || round.mode !== 'confessions' || round.phase !== 'collecting' ||
            !round.submitters.includes(author) ||
            Object.prototype.hasOwnProperty.call(round.subjects, author) ||
            !room.players.includes(subject) ||
            !round.participants.includes(subject) || subject === author) return;
        round.subjects[author] = subject;
        const question = ConfessionsMode.formatQuestion(round.question, subject);
        const writingState = {
            type: 'CONFESSION_WRITE_START',
            author,
            roundCount: room.roundCount,
            question,
            seconds: round.secondsRemaining
        };
        if (typeof Bots !== 'undefined' && Bots.isBot(author)) {
            const currentRound = round;
            setTimeout(() => {
                if (round !== currentRound || round.phase !== 'collecting' ||
                    Object.prototype.hasOwnProperty.call(round.submissions, author)) return;
                const response = Bots.chooseConfessionAnswer(
                    room.currentCategory,
                    currentRound.botAnswers
                );
                currentRound.botAnswers.push(response);
                completeConfessionSubmission(author, response);
            }, Bots.decisionDelay());
        } else if (author === net.myName) {
            showConfessionWriting({
                author,
                roundCount: room.roundCount,
                question
            });
        } else {
            sendToPlayer(author, writingState);
        }
    }

    function submitAnswer(player, response) {
        if (!round || round.mode !== 'confessions' || round.phase !== 'collecting' ||
            !Object.prototype.hasOwnProperty.call(round.subjects, player) ||
            Object.prototype.hasOwnProperty.call(round.submissions, player) ||
            typeof response !== 'string') return;
        const answer = response.trim();
        if (!answer || answer.length > MAX_RESPONSE_LENGTH) return;
        completeConfessionSubmission(player, answer);
    }

    function finishConfessionCollection() {
        if (!round || round.mode !== 'confessions' || round.phase !== 'collecting') return;
        const availableSubjects = round.participants.filter(player => room.players.includes(player));
        round.submitters.forEach(author => {
            if (Object.prototype.hasOwnProperty.call(round.submissions, author)) return;
            const candidates = availableSubjects.filter(player => player !== author);
            const subject = round.subjects[author] ||
                candidates[Math.floor(Math.random() * candidates.length)] || '';
            round.subjects[author] = subject;
            round.submissions[author] = {
                author,
                subject,
                response: 'No response was submitted.',
                correctAuthorGuessers: [],
                correctSubjectGuessers: []
            };
        });
        startConfessionGuessing();
    }

    function startConfessionGuessing() {
        if (!round || round.mode !== 'confessions' || round.phase !== 'collecting') return;
        clearPhaseTimer();
        round.phase = 'guessing';
        round.entryOrder = ConfessionsMode.shuffle(Object.keys(round.submissions));
        round.entryIndex = -1;
        startNextConfessionGuess();
    }

    function finishConfessionGuess() {
        if (!round || round.mode !== 'confessions' || round.phase !== 'guessing') return;
        clearPhaseTimer();
        const entry = round.submissions[round.currentAuthor];
        if (entry) {
            const result = ConfessionsMode.getGuessResult(entry, round.votes);
            entry.correctAuthorGuessers = result.correctAuthorGuessers;
            entry.correctSubjectGuessers = result.correctSubjectGuessers;
            awardPoints(result.points);
        }
        round.phase = 'advancing';
        startNextConfessionGuess();
    }

    function startNextConfessionGuess() {
        if (!round || round.mode !== 'confessions' ||
            !['guessing', 'advancing'].includes(round.phase)) return;
        round.entryIndex++;
        if (round.entryIndex >= round.entryOrder.length) {
            finishConfessionRound();
            return;
        }
        round.phase = 'guessing';
        round.currentAuthor = round.entryOrder[round.entryIndex];
        const entry = round.submissions[round.currentAuthor];
        round.candidates = round.entryOrder.slice();
        round.eligible = round.participants.filter(player =>
            room.players.includes(player) && player !== entry.author
        );
        round.votes = {};
        room.communityVotes = round.votes;
        room.phase = 'socialGuessing';
        const message = {
            type: 'CONFESSION_GUESS_START',
            roundCount: room.roundCount,
            entryIndex: round.entryIndex,
            totalEntries: round.entryOrder.length,
            question: ConfessionsMode.previewQuestion(round.question),
            response: entry.response,
            players: round.candidates,
            subjectPlayers: round.participants
        };
        round.participants.forEach(player => {
            if (!room.players.includes(player) ||
                (typeof Bots !== 'undefined' && Bots.isBot(player))) return;
            if (player === entry.author) {
                const waitMessage = {
                    type: 'SOCIAL_WAIT',
                    mode: 'confessions',
                    roundCount: room.roundCount,
                    phase: 'socialGuessing',
                    message: 'The lobby is guessing who wrote your response.'
                };
                if (player === net.myName) showWait(
                    'confessions',
                    room.roundCount,
                    waitMessage.message,
                    'socialGuessing'
                );
                else sendToPlayer(player, waitMessage);
                return;
            }
            const playerMessage = { ...message, isAuthor: player === entry.author };
            if (player === net.myName) showConfessionGuess(playerMessage);
            else sendToPlayer(player, playerMessage);
        });
        if (round.eligible.length === 0) {
            finishConfessionGuess();
            return;
        }
        startPhaseTimer(room.voteTimeLimit, finishConfessionGuess);
        if (typeof Bots !== 'undefined') {
            round.eligible.filter(player => Bots.isBot(player)).forEach((player, index) => {
                const currentRound = round;
                setTimeout(() => {
                    if (round !== currentRound || round.phase !== 'guessing' ||
                        round.currentAuthor !== entry.author ||
                        Object.prototype.hasOwnProperty.call(round.votes, player)) return;
                    const authorChoices = round.candidates.filter(candidate => candidate !== player);
                    if (authorChoices.length && round.participants.length) {
                        const authorGuess = authorChoices[
                            Math.floor(Math.random() * authorChoices.length)
                        ];
                        const subjectChoices = round.participants.filter(candidate =>
                            candidate !== authorGuess
                        );
                        const subjectGuess = subjectChoices[
                            Math.floor(Math.random() * subjectChoices.length)
                        ];
                        recordConfessionGuess(
                            player,
                            authorGuess,
                            subjectGuess
                        );
                    }
                }, Bots.decisionDelay() + index * 100);
            });
        }
    }

    function recordConfessionGuess(voter, authorGuess, subjectGuess) {
        if (!round || round.mode !== 'confessions' || round.phase !== 'guessing' ||
            !round.eligible.includes(voter) ||
            Object.prototype.hasOwnProperty.call(round.votes, voter) ||
            !round.candidates.includes(authorGuess) || voter === authorGuess ||
            !round.participants.includes(subjectGuess) || subjectGuess === authorGuess) return;
        round.votes[voter] = { author: authorGuess, subject: subjectGuess };
        if (Object.keys(round.votes).length >= round.eligible.length) finishConfessionGuess();
    }

    function finishConfessionRound() {
        if (!round || round.mode !== 'confessions' || round.phase === 'results') return;
        clearPhaseTimer();
        round.phase = 'results';
        room.phase = 'results';
        room.roundActive = false;
        const reveal = {
            type: 'SOCIAL_ROUND_REVEAL',
            mode: 'confessions',
            roundCount: room.roundCount,
            question: round.question,
            submissions: round.entryOrder.map(author => round.submissions[author]),
            scores: room.scores
        };
        broadcastToAll(reveal);
        showReveal(reveal);
    }

    function getPlayerFromAction(data, connection) {
        return connection ? connection._kickName : data.player;
    }

    function handleHostAction(data, connection) {
        const player = getPlayerFromAction(data, connection);
        if (!player) return;
        if (data.type === 'CONFESSION_SUBJECT') {
            if (round && round.mode === 'confessions' && round.phase === 'collecting' &&
                round.submitters.includes(player) && typeof data.subject === 'string') {
                beginConfessionWriting(player, data.subject);
            }
        } else if (data.type === 'CONFESSION_ANSWER') {
            submitAnswer(player, data.response);
        } else if (data.type === 'CONFESSION_GUESS') {
            recordConfessionGuess(player, data.authorGuess, data.subjectGuess);
        }
    }

    function selectQuestion(mode) {
        const question = getRoundQuestion(mode);
        if (!question) {
            showToast('No suitable questions are available in this category.');
            return null;
        }
        room.playedQuestions.push(question);
        return question;
    }

    function startRound(requestedMode) {
        const mode = requestedMode || room.gameMode;
        if (net.role !== 'host' || !isMode(mode)) return;
        const minimumPlayers = 3;
        if (room.players.length < minimumPlayers) {
            showToast(`Need at least ${minimumPlayers} players.`);
            return;
        }
        if (room.maxRounds !== 'unlimited' && room.roundCount >= room.maxRounds) {
            handleData({ type: 'GAME_OVER', scores: room.scores, lateJoiners: room.lateJoiners }, null);
            broadcastToAll({ type: 'GAME_OVER', scores: room.scores, lateJoiners: room.lateJoiners });
            return;
        }
        const question = selectQuestion(mode);
        if (!question) return;
        room.gameMode = mode;
        room.lateJoiners = [];
        room.roundCount++;
        room.currentCategory = room.currentCategory || 'classic';
        room.currentPrompt = '';
        room.cards = [];
        room.activeWriters = [];
        room.communityVotes = {};
        room.players.forEach(player => {
            if (!(player in room.scores)) room.scores[player] = 0;
        });
        clearPhaseTimer();

        if (mode === 'confessions') {
            const participants = room.players.filter(player => !room.lateJoiners.includes(player));
            room.currentSubject = '';
            room.currentPrompt = question;
            room.activeWriters = participants.slice();
            round = {
                mode,
                phase: 'collecting',
                question,
                participants,
                submitters: participants.slice(),
                subjects: {},
                submissions: {},
                botAnswers: [],
                entryOrder: [],
                entryIndex: -1,
                currentAuthor: null,
                candidates: [],
                eligible: [],
                votes: {}
            };
            room.phase = 'socialCollecting';
            room.roundActive = true;
            const start = {
                type: 'CONFESSION_AUTHOR_START',
                question,
                roundCount: room.roundCount
            };
            participants.forEach(author => {
                if (typeof Bots !== 'undefined' && Bots.isBot(author)) return;
                const authorStart = {
                    ...start,
                    author,
                    players: participants.filter(player => player !== author)
                };
                if (author === net.myName) {
                    showConfessionSubject(authorStart);
                } else {
                    sendToPlayer(author, authorStart);
                }
            });
            startPhaseTimer(room.timeLimit, finishConfessionCollection);
            if (typeof Bots !== 'undefined') {
                participants.filter(player => Bots.isBot(player)).forEach((bot, index) => {
                    const currentRound = round;
                    setTimeout(() => {
                        if (round !== currentRound || round.phase !== 'collecting' ||
                            Object.prototype.hasOwnProperty.call(round.submissions, bot)) return;
                        const subject = Bots.chooseOtherPlayer(
                            round.participants.filter(player => room.players.includes(player)),
                            bot
                        );
                        if (subject) beginConfessionWriting(bot, subject);
                    }, Bots.decisionDelay() + index * 100);
                });
            }
        }
    }

    function showConfessionReveal(data) {
        viewer = { mode: 'confessions', roundCount: data.roundCount, phase: 'results' };
        setSharedRound('confessions', 'results', data.roundCount);
        room.scores = data.scores || room.scores;
        room.currentSubject = '';
        room.currentPrompt = ConfessionsMode.previewQuestion(data.question);
        room.cards = [];
        room.communityVotes = {};
        confessionRevealEntries = Array.isArray(data.submissions) ? data.submissions : [];
        confessionRevealIndex = 0;
        renderPanel({
            mode: 'confessions',
            title: 'CONFESSIONS REVEALED',
            roundText: `Round ${data.roundCount}`,
            prompt: room.currentPrompt,
            status: 'Use Previous and Next to reveal each answer.'
        });
        $('socialModeReveal').hidden = false;
        $('socialModeStatus').hidden = true;
        $('socialModeTimer').hidden = true;
        renderConfessionRevealEntry();
        const nextButton = $('socialModeNextBtn');
        const roundLimitReached = room.maxRounds !== 'unlimited' &&
            room.roundCount >= room.maxRounds;
        if (net.role === 'host') {
            nextButton.hidden = false;
            nextButton.style.display = 'block';
            nextButton.disabled = false;
            nextButton.textContent = roundLimitReached ? 'End Game' : 'Next Round';
            nextButton.onclick = () => startRound();
            $('phoneConfessionFooter').hidden = false;
        } else {
            nextButton.hidden = true;
            nextButton.style.display = 'none';
            $('phoneConfessionFooter').hidden = true;
        }
    }

    function renderConfessionRevealEntry() {
        const entry = confessionRevealEntries[confessionRevealIndex];
        $('socialModeRevealCount').textContent = confessionRevealEntries.length
            ? `Submission ${confessionRevealIndex + 1} of ${confessionRevealEntries.length}`
            : 'No submissions this round';
        $('socialModeRevealSubject').textContent =
            entry ? entry.subject || 'No subject selected' : 'No submissions';
        $('socialModeRevealResponse').textContent =
            entry ? entry.response || 'No answer submitted.' : 'There are no answers to reveal.';
        $('socialModeRevealAuthor').textContent = entry ? entry.author || 'Unknown' : '—';
        $('socialModeRevealAuthorGuesses').textContent =
            entry ? (entry.correctAuthorGuessers || []).join(', ') || 'Nobody' : '—';
        $('socialModeRevealSubjectGuesses').textContent =
            entry ? (entry.correctSubjectGuessers || []).join(', ') || 'Nobody' : '—';
        $('socialModeRevealPrevious').disabled =
            !entry || confessionRevealIndex === 0;
        $('socialModeRevealNext').disabled =
            !entry || confessionRevealIndex >= confessionRevealEntries.length - 1;
    }

    function changeConfessionReveal(offset) {
        if (!confessionRevealEntries.length) return;
        confessionRevealIndex = Math.max(
            0,
            Math.min(confessionRevealEntries.length - 1, confessionRevealIndex + offset)
        );
        renderConfessionRevealEntry();
    }

    function showReveal(data) {
        showConfessionReveal(data);
    }

    function buildViewerState(player) {
        if (!round) return null;
        if (room.lateJoiners.includes(player) && round.phase !== 'results') {
            return {
                kind: 'wait',
                mode: round.mode,
                roundCount: room.roundCount,
                phase: room.phase,
                message: 'You joined during a round. You can play in the next one.'
            };
        }
        if (round.phase === 'results') {
            return {
                kind: 'reveal',
                mode: 'confessions',
                reveal: {
                    mode: 'confessions',
                    roundCount: room.roundCount,
                    question: round.question,
                    submissions: round.entryOrder.map(author => round.submissions[author]),
                    scores: room.scores
                }
            };
        }
        if (round.mode === 'confessions') {
            if (round.phase === 'collecting') {
                if (!round.submitters.includes(player)) {
                    return {
                        kind: 'wait',
                        mode: 'confessions',
                        roundCount: room.roundCount,
                        phase: 'socialCollecting',
                        message: 'You can join the next round.'
                    };
                }
                if (Object.prototype.hasOwnProperty.call(round.submissions, player)) {
                    return {
                        kind: 'wait',
                        mode: 'confessions',
                        roundCount: room.roundCount,
                        phase: 'socialCollecting',
                        message: 'Your response is in. Waiting for everyone else.'
                    };
                }
                if (Object.prototype.hasOwnProperty.call(round.subjects, player)) {
                    return {
                        kind: 'confession-writing',
                        mode: 'confessions',
                        roundCount: room.roundCount,
                        author: player,
                        question: ConfessionsMode.formatQuestion(round.question, round.subjects[player])
                    };
                }
                return {
                    kind: 'confession-subject',
                    mode: 'confessions',
                    roundCount: room.roundCount,
                    author: player,
                    question: round.question,
                    players: round.participants.filter(candidate =>
                        candidate !== player && room.players.includes(candidate)
                    )
                };
            }
            if (round.phase === 'guessing') {
                const entry = round.submissions[round.currentAuthor];
                if (player === entry.author) {
                    return {
                        kind: 'wait',
                        mode: 'confessions',
                        roundCount: room.roundCount,
                        phase: 'socialGuessing',
                        message: 'The lobby is guessing who wrote your response.'
                    };
                }
                return {
                    kind: 'confession-guess',
                    mode: 'confessions',
                    roundCount: room.roundCount,
                    entryIndex: round.entryIndex,
                    totalEntries: round.entryOrder.length,
                    question: ConfessionsMode.previewQuestion(round.question),
                    response: entry.response,
                    isAuthor: player === entry.author,
                    players: round.candidates,
                    subjectPlayers: round.participants,
                    authorGuess: round.votes[player] && round.votes[player].author,
                    hasVoted: Object.prototype.hasOwnProperty.call(round.votes, player)
                };
            }
            return {
                kind: 'wait',
                mode: 'confessions',
                roundCount: room.roundCount,
                phase: 'socialCollecting',
                message: 'The submissions are being prepared.'
            };
        }
        return null;
    }

    function sendStateToConnection(connection, player) {
        if (!connection || !connection.open || !isMode(room.gameMode)) return;
        if (!round && room.phase === 'lobby') {
            try {
                connection.send({
                    type: 'SYNC_LOBBY',
                    players: room.players,
                    category: room.currentCategory,
                    gameMode: room.gameMode,
                    coinCategory: room.coinCategory,
                    coinModeConfig: room.coinModeConfig,
                    casinoCategory: room.casinoCategory,
                    gamblingEnabled: room.gamblingEnabled,
                    playedQuestions: room.playedQuestions,
                    timeLimit: room.timeLimit,
                    voteTimeLimit: room.voteTimeLimit,
                    maxRounds: room.maxRounds,
                    roundCount: room.roundCount,
                    scores: room.scores,
                    lateJoiners: room.lateJoiners
                });
            } catch (error) {
                console.error(`Could not sync ${player}'s social-mode lobby.`, error);
            }
            return;
        }
        const state = buildViewerState(player);
        if (!state) return;
        try {
            connection.send({ type: 'SOCIAL_SYNC', state });
        } catch (error) {
            console.error(`Could not sync ${player}'s social-mode state.`, error);
        }
    }

    function applySync(state) {
        if (!state || typeof state !== 'object') return;
        const mode = state.mode ||
            (typeof state.kind === 'string' && state.kind.indexOf('confession') === 0
                ? 'confessions'
                : 'confessions');
        room.gameMode = mode;
        room.roundCount = state.roundCount;
        if (state.kind === 'wait') {
            showWait(state.mode, state.roundCount, state.message, state.phase);
        } else if (state.kind === 'confession-subject') {
            showConfessionSubject(state);
        } else if (state.kind === 'confession-writing') {
            showConfessionWriting(state);
        } else if (state.kind === 'confession-guess') {
            showConfessionGuess(state);
        } else if (state.kind === 'reveal') {
            showReveal(state.reveal);
        }
    }

    function handleClientMessage(data) {
        if (data.type === 'SOCIAL_WAIT') {
            showWait(data.mode, data.roundCount, data.message, data.phase);
        } else if (data.type === 'SOCIAL_LATE_JOIN') {
            showWait(data.mode, data.roundCount, 'You joined during a round. You can play in the next one.', data.phase);
        } else if (data.type === 'SOCIAL_SYNC') {
            applySync(data.state);
        } else if (data.type === 'CONFESSION_AUTHOR_START') {
            if (data.author === net.myName) showConfessionSubject(data);
        } else if (data.type === 'CONFESSION_WRITE_START') {
            if (data.author === net.myName) showConfessionWriting(data);
        } else if (data.type === 'CONFESSION_SUBMITTED') {
            if (data.roundCount === room.roundCount) {
                showWait('confessions', data.roundCount,
                    `${data.count} of ${data.total} responses submitted. Waiting for the room.`,
                    'socialCollecting');
            }
        } else if (data.type === 'CONFESSION_SUBMISSION_PROGRESS') {
            if (viewer.mode === 'confessions' && viewer.roundCount === data.roundCount &&
                viewer.phase === 'waiting') {
                $('socialModeStatus').textContent =
                    `${data.count} of ${data.total} responses submitted. Waiting for the room.`;
            }
        } else if (data.type === 'CONFESSION_GUESS_START') {
            showConfessionGuess(data);
        } else if (data.type === 'SOCIAL_ROUND_REVEAL') {
            showReveal(data);
        }
    }

    function handleNetwork(data, connection) {
        if (!handles(data.type)) return false;
        if (net.role === 'host' && connection &&
            ['CONFESSION_SUBJECT', 'CONFESSION_ANSWER', 'CONFESSION_GUESS'].includes(data.type)) {
            handleHostAction(data, connection);
        } else if (net.role === 'host' &&
            ['CONFESSION_SUBJECT', 'CONFESSION_ANSWER', 'CONFESSION_GUESS'].includes(data.type)) {
            handleHostAction(data, null);
        } else {
            handleClientMessage(data);
        }
        return true;
    }

    function refreshConfessionSubjects() {
        if (!round || round.mode !== 'confessions' || round.phase !== 'collecting') return;
        const availablePlayers = round.participants.filter(player => room.players.includes(player));
        round.submitters.forEach(author => {
            if (!room.players.includes(author) ||
                Object.prototype.hasOwnProperty.call(round.subjects, author) ||
                (typeof Bots !== 'undefined' && Bots.isBot(author))) return;
            const data = {
                type: 'CONFESSION_AUTHOR_START',
                author,
                roundCount: room.roundCount,
                question: round.question,
                players: availablePlayers.filter(player => player !== author)
            };
            if (author === net.myName) showConfessionSubject(data);
            else sendToPlayer(author, data);
        });
    }

    function onPlayerLeft(player) {
        if (!round) return;
        if (round.mode === 'confessions') {
            if (round.phase === 'collecting') {
                if (!Object.prototype.hasOwnProperty.call(round.submissions, player)) {
                    round.submitters = round.submitters.filter(name => name !== player);
                    delete round.subjects[player];
                    maybeStartConfessionGuessing();
                }
                refreshConfessionSubjects();
            } else if (round.phase === 'guessing') {
                round.eligible = round.eligible.filter(name => name !== player);
                delete round.votes[player];
                if (Object.keys(round.votes).length >= round.eligible.length) {
                    finishConfessionGuess();
                }
            }
            return;
        }
    }

    function reset() {
        clearPhaseTimer();
        round = null;
        viewer = {};
    }

    return {
        isMode,
        handles,
        setQuestions,
        getCategories,
        startRound,
        handleNetwork,
        sendStateToConnection,
        onPlayerLeft,
        reset,
        submitConfession,
        changeConfessionReveal
    };
})();
