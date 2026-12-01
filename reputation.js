const ReputationMode = (() => {
    const SUBJECT_TOKEN = /(?:\[\s*subject\d*\s*\]|\{\s*subject\d*\s*\})/i;

    function getQuestionPool(questions) {
        return (Array.isArray(questions) ? questions : []).filter(question =>
            typeof question === 'string' &&
            !SUBJECT_TOKEN.test(question) &&
            /^Who\b/i.test(question)
        );
    }

    function getPoints(round) {
        const points = {};
        Object.values(round.votes).forEach(target => {
            points[target] = (points[target] || 0) + 1;
        });
        return points;
    }

    return {
        getQuestionPool,
        getPoints
    };
})();
