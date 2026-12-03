const ConfessionsMode = (() => {
    const MAX_RESPONSE_LENGTH = 500;
    const SUBJECT_TOKEN = /(?:\[subject\]|\{subject\})/gi;
    const NUMBERED_SUBJECT_TOKEN = /(?:\[subject\d+\]|\{subject\d+\})/i;

    function getQuestionPool(questions) {
        return (Array.isArray(questions) ? questions : []).filter(question =>
            typeof question === 'string' &&
            (question.match(SUBJECT_TOKEN) || []).length === 1 &&
            !NUMBERED_SUBJECT_TOKEN.test(question)
        );
    }

    function formatQuestion(question, subject) {
        if (typeof question !== 'string' ||
            (question.match(SUBJECT_TOKEN) || []).length !== 1 ||
            typeof subject !== 'string' || !subject.trim()) {
            throw new Error('Confessions requires one subject placeholder and a selected player.');
        }
        return question.replace(SUBJECT_TOKEN, () => subject.trim());
    }

    function previewQuestion(question) {
        return formatQuestion(question, 'the person you choose');
    }

    function showSubject(data, ui) {
        ui.setViewer({
            mode: 'confessions',
            author: data.author,
            roundCount: data.roundCount,
            phase: 'subject'
        });
        ui.setSharedRound('confessions', 'socialSubject', data.roundCount);
        ui.renderPanel({
            mode: 'confessions',
            title: 'PICK A SUBJECT',
            roundText: `Round ${data.roundCount}`,
            prompt: previewQuestion(data.question),
            status: 'Who should your answer be about?'
        });
        data.players.forEach(player => ui.addChoice(player, () => {
            ui.setStatus('Waiting for your question...');
            ui.clearActions();
            if (!ui.sendAction({ type: 'CONFESSION_SUBJECT', subject: player })) {
                showSubject(data, ui);
            }
        }));
    }

    function showWriting(data, ui) {
        ui.setViewer({
            mode: 'confessions',
            author: data.author,
            roundCount: data.roundCount,
            phase: 'writing',
            question: data.question
        });
        ui.setSharedRound('confessions', 'socialWriting', data.roundCount);
        ui.renderPanel({
            mode: 'confessions',
            title: 'WRITE AN ANSWER',
            roundText: `Round ${data.roundCount}`,
            prompt: data.question,
            status: 'Answer the question below. Your name stays hidden.'
        });
        ui.setResponseVisible(true);
        ui.clearResponse();
        ui.setSubmitDisabled(false);
        ui.focusResponse();
    }

    function submitResponse(viewer, ui) {
        if (viewer.mode !== 'confessions' || viewer.phase !== 'writing') return;
        const response = ui.getResponse().trim();
        if (!response) {
            ui.showToast('Write a response before submitting.');
            return;
        }
        if (response.length > MAX_RESPONSE_LENGTH) {
            ui.showToast('Keep your response under 500 characters.');
            return;
        }
        ui.setSubmitDisabled(true);
        ui.setStatus('Response locked. Waiting for the room...');
        if (!ui.sendAction({ type: 'CONFESSION_ANSWER', response })) {
            ui.setSubmitDisabled(false);
            ui.setStatus('Write an anonymous response.');
        }
    }

    function getGuessView(data) {
        const guessingSubject = !!data.authorGuess;
        return {
            title: guessingSubject ? 'WHO WAS IT ABOUT?' : 'WHO WROTE THIS?',
            step: guessingSubject ? 2 : 1,
            stepLabel: guessingSubject ? 'GUESS THE SUBJECT' : 'GUESS THE WRITER',
            prompt: data.question,
            response: data.response,
            status: data.hasVoted
                ? 'Your guesses are locked. Waiting for the next submission...'
                : guessingSubject
                    ? `Who do you think ${data.authorGuess} wrote about?`
                    : 'Choose who you think wrote this response.'
        };
    }

    function getGuessResult(entry, votes) {
        const points = {};
        const correctAuthorGuessers = [];
        const correctSubjectGuessers = [];
        Object.entries(votes).forEach(([voter, guess]) => {
            if (guess.author === entry.author) {
                correctAuthorGuessers.push(voter);
                points[voter] = (points[voter] || 0) + 1;
            }
            if (guess.subject === entry.subject) {
                correctSubjectGuessers.push(voter);
                points[voter] = (points[voter] || 0) + 1;
            }
        });
        return { points, correctAuthorGuessers, correctSubjectGuessers };
    }

    function shuffle(values) {
        const result = values.slice();
        for (let index = result.length - 1; index > 0; index--) {
            const swapIndex = Math.floor(Math.random() * (index + 1));
            [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
        }
        return result;
    }

    function buildRevealCards(submissions, roundCount) {
        return submissions.map(entry => {
            const subject = entry.subject || 'no subject was selected';
            const correctAuthorGuessers = entry.correctAuthorGuessers || [];
            const correctSubjectGuessers = entry.correctSubjectGuessers || [];
            return {
                id: `confession:${room.id}:${roundCount}:${entry.author}`,
                creator: entry.author,
                text: `About ${subject}:\n\n${entry.response}\n\n` +
                    `Correct writer guesses: ${correctAuthorGuessers.join(', ') || 'Nobody'}\n` +
                    `Correct subject guesses: ${correctSubjectGuessers.join(', ') || 'Nobody'}`,
                revealAuthor: true
            };
        });
    }

    function getRevealView(data) {
        return {
            title: 'CONFESSIONS REVEALED',
            prompt: previewQuestion(data.question),
            status: 'Draw each card to reveal who wrote it and who they wrote about.'
        };
    }

    return {
        MAX_RESPONSE_LENGTH,
        getQuestionPool,
        formatQuestion,
        previewQuestion,
        showSubject,
        showWriting,
        submitResponse,
        getGuessView,
        getGuessResult,
        shuffle,
        buildRevealCards,
        getRevealView
    };
})();
