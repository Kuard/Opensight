const Animations = (() => {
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
            notebook.classList.contains('is-opening-pending')) return;
        if (window.Vibrate && window.Vibrate.click) window.Vibrate.click();
        Sound.draw();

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
                !document.getElementById('scrMenu').classList.contains('active')) return;
            notebook.classList.add('is-opening');
            notebook.openTimer = window.setTimeout(() => {
                notebook.openTimer = null;
                if (notebook.classList.contains('is-opening')) notebook.classList.add('is-zooming');
            }, duration(740));
        });
    }

    const introNotebook = document.getElementById('introNotebook');
    if (introNotebook) {
        introNotebook.addEventListener('animationend', event => {
            if (event.animationName === 'notebookRise') introNotebook.classList.remove('is-intro');
        });
    }
    window.openNotebook = openNotebook;

    return { duration, prefersReducedMotion, replay };
})();
