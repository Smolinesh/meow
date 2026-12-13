'use strict';

// Тема: «auto» слідує за iPhone, «light» і «dark» вибираються в налаштуваннях.
// Підключається в <head> до стилів, щоб тло не блимало темним перед світлою темою.
(function () {
    const KEY = 'ft.theme';
    const BAR = { dark: '#181a24', light: '#ecebe8' };
    const query = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null;
    const readMode = () => {
        try { const value = localStorage.getItem(KEY); return value === 'light' || value === 'dark' ? value : 'auto'; } catch (error) { return 'auto'; }
    };
    const resolve = mode => mode === 'auto' ? (query && query.matches ? 'light' : 'dark') : mode;
    function apply() {
        const theme = resolve(readMode());
        document.documentElement.dataset.theme = theme;
        const bar = document.querySelector('meta[name="theme-color"]');
        if (bar) bar.setAttribute('content', BAR[theme]);
        window.IS_LIGHT = theme === 'light';
        return theme;
    }
    window.themeMode = readMode;
    window.setThemeMode = mode => {
        try { if (mode === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, mode); } catch (error) { /* без сховища вибір не збережеться */ }
        apply();
        window.dispatchEvent(new Event('themechange'));
    };
    if (query && query.addEventListener) query.addEventListener('change', () => {
        if (readMode() !== 'auto') return;
        apply();
        window.dispatchEvent(new Event('themechange'));
    });
    apply();
})();
