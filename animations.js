const Animations = (() => {
    const notebookPaletteNames = ['green', 'red', 'blue', 'ochre', 'plum'];
    const notebookPalettes = [
        {
            '--notebook-cover-light': '#28745f',
            '--notebook-cover-base': '#1c604e',
            '--notebook-cover-deep': '#174c40',
            '--notebook-cover-border': 'rgba(12, 49, 39, .75)',
            '--notebook-cover-glow': 'rgba(105, 163, 130, .34)',
            '--notebook-cover-edge-light': 'rgba(220, 247, 235, .2)',
            '--notebook-cover-shade': 'rgba(7, 33, 27, .16)',
            '--notebook-cover-inside': '#1d402f',
            '--notebook-cover-inside-edge': '#234a36'
        },
        {
            '--notebook-cover-light': '#a64c55',
            '--notebook-cover-base': '#7d3540',
            '--notebook-cover-deep': '#572630',
            '--notebook-cover-border': 'rgba(59, 20, 25, .78)',
            '--notebook-cover-glow': 'rgba(255, 190, 177, .3)',
            '--notebook-cover-edge-light': 'rgba(255, 231, 220, .22)',
            '--notebook-cover-shade': 'rgba(48, 12, 17, .2)',
            '--notebook-cover-inside': '#512b32',
            '--notebook-cover-inside-edge': '#642f38'
        },
        {
            '--notebook-cover-light': '#527ca0',
            '--notebook-cover-base': '#385e82',
            '--notebook-cover-deep': '#263f5a',
            '--notebook-cover-border': 'rgba(24, 43, 62, .78)',
            '--notebook-cover-glow': 'rgba(185, 218, 245, .3)',
            '--notebook-cover-edge-light': 'rgba(225, 241, 255, .22)',
            '--notebook-cover-shade': 'rgba(13, 30, 48, .2)',
            '--notebook-cover-inside': '#2d4965',
            '--notebook-cover-inside-edge': '#365675'
        },
        {
            '--notebook-cover-light': '#c59448',
            '--notebook-cover-base': '#a77732',
            '--notebook-cover-deep': '#76501f',
            '--notebook-cover-border': 'rgba(83, 55, 19, .78)',
            '--notebook-cover-glow': 'rgba(255, 229, 169, .32)',
            '--notebook-cover-edge-light': 'rgba(255, 243, 212, .25)',
            '--notebook-cover-shade': 'rgba(59, 37, 10, .2)',
            '--notebook-cover-inside': '#745527',
            '--notebook-cover-inside-edge': '#8c672d'
        },
        {
            '--notebook-cover-light': '#89658d',
            '--notebook-cover-base': '#684c6e',
            '--notebook-cover-deep': '#49364f',
            '--notebook-cover-border': 'rgba(43, 27, 49, .8)',
            '--notebook-cover-glow': 'rgba(224, 194, 230, .3)',
            '--notebook-cover-edge-light': 'rgba(245, 230, 250, .22)',
            '--notebook-cover-shade': 'rgba(29, 17, 35, .22)',
            '--notebook-cover-inside': '#48364e',
            '--notebook-cover-inside-edge': '#5a4260'
        }
    ];
    let notebookPaletteIndex = Math.floor(Math.random() * notebookPaletteNames.length);

    function applyNotebookPalette(notebook, paletteIndex) {
        notebook.dataset.coverPalette = notebookPaletteNames[paletteIndex];
        Object.entries(notebookPalettes[paletteIndex]).forEach(([property, value]) => {
            notebook.style.setProperty(property, value);
        });
    }

    function randomizeNotebookPalette(notebook) {
        if (!notebook) return;
        const nextIndex = Math.floor(Math.random() * (notebookPalettes.length - 1));
        notebookPaletteIndex = nextIndex >= notebookPaletteIndex ? nextIndex + 1 : nextIndex;
        applyNotebookPalette(notebook, notebookPaletteIndex);
    }

    function prefersReducedMotion() {
        return !!(window.matchMedia &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }

    function duration(milliseconds) {
        return prefersReducedMotion() ? 0 : milliseconds;
    }

    function replay(element, className) {
        if (!element) return;
        element.classList.remove(className);
        void element.offsetWidth;
        element.classList.add(className);
    }

    function openNotebook() {
        const notebook = document.getElementById('introNotebook');
        if (!notebook || notebook.classList.contains('is-opening') ||
            notebook.classList.contains('is-opening-pending') ||
            notebook.classList.contains('is-intro')) return;
        if (window.Vibrate && window.Vibrate.click) window.Vibrate.click();
        Sound.draw();
        Sound.playEffect('pageFlip');

        const cover = notebook.querySelector('.notebook-cover-face');
        if (cover) {
            cover.inert = true;
            cover.setAttribute('aria-hidden', 'true');
        }
        notebook.classList.remove('is-rising');
        notebook.classList.add('is-opening-pending');
        window.requestAnimationFrame(() => {
            notebook.classList.remove('is-opening-pending');
            if (!notebook.isConnected ||
                !document.getElementById('scrMenu').classList.contains('active')) {
                if (cover) {
                    cover.inert = false;
                    cover.setAttribute('aria-hidden', 'false');
                }
                return;
            }
            applyNotebookPalette(notebook, notebookPaletteIndex);
            notebook.classList.add('is-opening');
        });
    }

    const introNotebook = document.getElementById('introNotebook');
    if (introNotebook) {
        applyNotebookPalette(introNotebook, notebookPaletteIndex);
        introNotebook.addEventListener('animationend', event => {
            if (event.animationName === 'notebookRise') introNotebook.classList.remove('is-rising');
            if (event.animationName === 'notebookCoverReveal') introNotebook.classList.remove('is-intro');
        });
    }
    window.openNotebook = openNotebook;

    return { duration, prefersReducedMotion, replay, randomizeNotebookPalette };
})();
