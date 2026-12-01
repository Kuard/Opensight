/**
 * Insight - Bot decision and timing helpers.
 * Game engines pass callbacks so bot actions use their normal state paths.
 */
const Bots = {
    classicAnswers: [
        '100% true.',
        'Classic behavior.',
        'Without a doubt.',
        'Secretly an expert.',
        'Probably under pressure.'
    ],

    openboxAnswers: {
        classic: [
            'I once made a sandwich and forgot to put the bread on both sides.',
            'Probably something involving snacks and an unnecessary spreadsheet.',
            'I tried to learn it from a video and confidently skipped step two.'
        ],
        spicy: [
            'I sent the message, put my phone down, and immediately picked it back up.',
            'I practiced the line in my head and then said something completely different.',
            'I would pretend to be casual while remembering every detail later.'
        ],
        deep: [
            'I needed time to understand why it mattered to me.',
            'A friend helped me see it from a kinder angle.',
            'I learned that changing my mind was not the same as giving up.'
        ],
        nsfw: [
            'I once planned the whole date around the dessert menu.',
            'I changed outfits, then went back to the first one.',
            'The most romantic part was that we both laughed at the same terrible joke.'
        ]
    },
    openboxBluffs: {
        classic: [
            'A very small problem that somehow required a color-coded plan.',
            'A snack combination that should not work but absolutely does.',
            'A confident decision made before reading the instructions.'
        ],
        spicy: [
            'A joke that sounded much smoother in the rehearsal.',
            'A very obvious hint delivered with absolutely no subtlety.',
            'A dramatic outfit change followed by choosing the original.'
        ],
        deep: [
            'A quiet moment when I finally noticed what I needed.',
            'An unexpected conversation that changed my perspective.',
            'A small promise that took longer than expected to keep.'
        ],
        nsfw: [
            'A dessert menu that completely changed the evening plan.',
            'A flirty joke that landed better than the planned compliment.',
            'A date outfit chosen after an unreasonable number of options.'
        ]
    },
    confessionAnswers: {
        classic: [
            'They would make a whole plan for a tiny problem and somehow make it work.',
            'They would notice the one detail everyone else missed.',
            'They would bring snacks and insist they were extra.',
            'They would say "I have got this" before checking what "this" is.',
            'They would act like it was no big deal, then tell the story for weeks.'
        ],
        trouble: [
            'They would call it an accident while still holding the evidence.',
            'They would make a questionable plan sound completely reasonable.',
            'They would start laughing before explaining what happened.',
            'They would volunteer everyone else, then mysteriously disappear.',
            'They would say "trust me" right before things got more complicated.'
        ],
        deep: [
            'They notice when someone is quiet, even if nobody else does.',
            'They remember the small things people thought they forgot.',
            'They try to make everyone feel included, even on hard days.',
            'They do not always say much, but they show up when it matters.',
            'They can make a rough day feel a little less heavy.'
        ],
        trash: [
            'They would lose their phone while using its flashlight.',
            'They would confidently take the wrong turn and call it a shortcut.',
            'They would open the fridge three times like new food might appear.',
            'They would start a story at the best part and forget the beginning.',
            "They would order one snack, then steal everyone else's."
        ]
    },
    openboxTruthStatements: {
        classic: [
            'I have memorized a phone number that I no longer use.',
            'I have made a meal using only things already in the kitchen.',
            'I have stayed awake all night to finish a book or show.'
        ],
        spicy: [
            'I have rehearsed a flirty message before sending it.',
            'I have pretended not to notice someone I liked.',
            'I have had a crush on someone I met through friends.'
        ],
        deep: [
            'I have changed my mind about something important to me.',
            'I have kept a promise even when it was difficult.',
            'I have asked someone for help when I needed it.'
        ],
        nsfw: [
            'I have gone on a date that lasted longer than I expected.',
            'I have made the first move on someone I liked.',
            'I have rehearsed a romantic compliment before saying it.'
        ]
    },

    isBot(name) {
        return typeof name === 'string' && name.toLowerCase().startsWith('bot');
    },

    decisionDelay() {
        return 3000 + Math.random() * 2000;
    },

    scheduleClassicAnswers(players, subject, isRoundActive, hasSubmitted, submit) {
        players.forEach(player => {
            if (!this.isBot(player) || player === subject) return;

            setTimeout(() => {
                if (!isRoundActive() || hasSubmitted(player)) return;
                const answer = this.classicAnswers[Math.floor(Math.random() * this.classicAnswers.length)];
                submit({
                    type: 'SUBMIT_CARD',
                    text: `[${player}] ${answer}`,
                    creator: player
                });
            }, this.decisionDelay());
        });
    },

    chooseOtherPlayer(players, subject) {
        const candidates = players.filter(player => player !== subject);
        return candidates[Math.floor(Math.random() * candidates.length)] || '';
    },

    chooseSide() {
        return Math.random() > 0.5 ? 'heads' : 'tails';
    },

    chooseOpenboxAnswer(question, category, isSubject) {
        const answerSet = isSubject ? this.openboxAnswers : this.openboxBluffs;
        const answers = answerSet[category] || answerSet.classic;
        return answers[Math.floor(Math.random() * answers.length)];
    },

    chooseConfessionAnswer(category, usedAnswers = []) {
        const answers = this.confessionAnswers[category] || this.confessionAnswers.classic;
        const unusedAnswers = answers.filter(answer => !usedAnswers.includes(answer));
        const choices = unusedAnswers.length ? unusedAnswers : answers;
        return choices[Math.floor(Math.random() * choices.length)];
    },

    chooseOpenboxTruth() {
        return Math.random() >= 0.5;
    },

    chooseOpenboxStatement(category) {
        const statements = this.openboxTruthStatements[category] || this.openboxTruthStatements.classic;
        return statements[Math.floor(Math.random() * statements.length)];
    },

    chooseOpenboxVote(answers) {
        if (!Array.isArray(answers) || answers.length === 0) return null;
        return answers[Math.floor(Math.random() * answers.length)].id;
    }
};

window.Bots = Bots;
