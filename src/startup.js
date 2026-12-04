const startup = (() => {
    const screen = document.querySelector('.boot-screen');
    const controls = [...document.querySelectorAll('[data-boot-lock]')];
    let failed = false;
    function begin() {
        if (failed) return;
        screen.hidden = false;
        for (const el of controls) {
            el.inert = true;
            el.setAttribute('aria-busy', 'true');
        }
    }
    function finish() {
        if (failed || screen.hidden) return;
        screen.hidden = true;
        for (const el of controls) {
            el.inert = false;
            el.removeAttribute('aria-busy');
        }
    }
    function fail(message) {
        if (screen.hidden || failed) return;
        failed = true;
        screen.dataset.failed = '';
        const box = screen.querySelector('.boot-error');
        box.hidden = false;
        box.firstElementChild.textContent = message;
        screen.setAttribute('aria-label', message);
        box.querySelector('button').onclick = () => location.reload();
        const back = box.querySelector('[data-return]');
        if (back) {
            back.hidden = !window.frameElement;
            back.onclick = () => window.frameElement?.parentElement.close();
        }
    }
    window.addEventListener(
        'error',
        (event) => {
            if (event.target?.tagName === 'SCRIPT' || event.error)
                fail('The workspace could not start. Reload to try again.');
        },
        true,
    );
    return { begin, finish, fail };
})();
