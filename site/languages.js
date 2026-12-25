// Yingrig Sangha website, languages.
// Shows the public site in the language chosen in the menu, from the texts in translations.js.
// The editor (Admin) stays in English. A text without a translation is shown as it was written.
// The language comes from the address (?lang=nl), then from the visitor's last choice, then English.
(function () {
  const LANGUAGES = { en: 'English', nl: 'Nederlands', fi: 'Suomi', de: 'Deutsch', sv: 'Svenska' };
  const CHOICE_KEY = 'yingrig_sangha_language_v1';
  const AREAS = ['public-app', 'article-reader-modal', 'lightbox-modal', 'inquiry-modal', 'toast-container'];
  const ATTRIBUTES = ['alt', 'title', 'placeholder', 'aria-label'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DATE = new RegExp('^(' + MONTHS.join('|') + ') (\\d{1,2}), (\\d{4})$');

  const texts = new Map(window.YINGRIG_TRANSLATIONS.map(t => [t.en, t]));
  const sentences = window.YINGRIG_TRANSLATED_SENTENCES;
  const keep = new Set(window.YINGRIG_KEEP);
  const englishTitle = document.title;
  const description = document.querySelector('meta[name="description"]');
  const englishDescription = description.content;
  let language = 'en';

  // Returns the text in the chosen language, and whether the translations know it.
  function look(text) {
    if (!/\p{Script=Latin}/u.test(text)) return { text, known: true };
    const entry = texts.get(text);
    if (entry && entry[language]) return { text: entry[language], known: true };
    if (keep.has(text)) return { text, known: true };

    const date = text.match(DATE);
    if (date) {
      const day = new Date(Date.UTC(+date[3], MONTHS.indexOf(date[1]), +date[2]));
      return { text: new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(day), known: true };
    }
    for (const sentence of sentences) {
      const found = text.match(sentence.en);
      if (!found) continue;
      let known = true;
      const parts = found.slice(1).map((part, i) => {
        if (!(sentence.translateParts || []).includes(i + 1)) return part;
        const inner = look(part);
        known = known && inner.known;
        return inner.text;
      });
      return { text: sentence[language].replace(/\{(\d)\}/g, (_, n) => parts[n - 1]), known };
    }
    for (const mark of [' — ', ' · ']) {
      if (!text.includes(mark)) continue;
      const parts = text.split(mark).map(look);
      return { text: parts.map(p => p.text).join(mark), known: parts.every(p => p.known) };
    }
    return { text, known: false };
  }

  function translate(source) {
    if (language === 'en') return { text: source, known: true };
    const words = source.replace(/\s+/g, ' ').trim();
    if (!words) return { text: source, known: true };
    const result = look(words);
    if (result.text === words) return { text: source, known: result.known };
    return { text: source.match(/^\s*/)[0] + result.text + source.match(/\s*$/)[0], known: result.known };
  }

  // Each text's English wording is remembered beside what was last shown, so that a second pass
  // changes nothing and choosing English brings the original back.
  const shownTexts = new WeakMap();
  const shownAttributes = new WeakMap();
  const skipped = (el) => !el || el.closest('[translate="no"], script, style, textarea');

  function translateText(node) {
    if (skipped(node.parentElement)) return;
    const before = shownTexts.get(node);
    const source = before && before.shown === node.nodeValue ? before.source : node.nodeValue;
    const { text } = translate(source);
    shownTexts.set(node, { source, shown: text });
    if (node.nodeValue !== text) node.nodeValue = text;
  }

  function translateAttributes(el) {
    if (skipped(el)) return;
    for (const name of ATTRIBUTES) {
      const value = el.getAttribute(name);
      if (!value) continue;
      const all = shownAttributes.get(el) || {};
      const source = all[name] && all[name].shown === value ? all[name].source : value;
      const { text } = translate(source);
      all[name] = { source, shown: text };
      shownAttributes.set(el, all);
      if (value !== text) el.setAttribute(name, text);
    }
  }

  function translateArea(root) {
    if (root.nodeType === Node.TEXT_NODE) return translateText(root);
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    translateAttributes(root);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.nodeType === Node.TEXT_NODE) translateText(node); else translateAttributes(node);
    }
  }

  const areas = AREAS.map(id => document.getElementById(id));
  const menus = Array.from(document.querySelectorAll('[data-language-menu]'));

  function show(chosen) {
    language = LANGUAGES[chosen] ? chosen : 'en';
    document.documentElement.lang = language;
    document.title = translate(englishTitle).text;
    description.content = translate(englishDescription).text;
    document.querySelectorAll('[data-translation-note]').forEach(el => el.classList.toggle('hidden', language === 'en'));
    menus.forEach(menu => {
      const select = menu.querySelector('select');
      select.value = language;
      select.setAttribute('aria-label', translate('Language').text);
      menu.querySelectorAll('[data-language-code]').forEach(el => { el.textContent = language.toUpperCase(); });
      menu.querySelectorAll('[data-language-name]').forEach(el => { el.textContent = LANGUAGES[language]; });
    });
    areas.forEach(translateArea);
  }

  function choose(chosen) {
    try { localStorage.setItem(CHOICE_KEY, chosen); } catch (e) {}
    const address = new URL(location.href);
    if (chosen === 'en') address.searchParams.delete('lang'); else address.searchParams.set('lang', chosen);
    history.replaceState(null, '', address);
    show(chosen);
  }

  menus.forEach(menu => {
    const select = menu.querySelector('select');
    select.innerHTML = Object.entries(LANGUAGES).map(([code, name]) => `<option value="${code}" lang="${code}">${name}</option>`).join('');
    select.addEventListener('change', () => choose(select.value));
  });

  const observer = new MutationObserver(changes => changes.forEach(change => {
    if (change.type === 'attributes') translateAttributes(change.target);
    else change.addedNodes.forEach(translateArea);
  }));
  areas.forEach(area => observer.observe(area, { childList: true, subtree: true, attributes: true, attributeFilter: ATTRIBUTES }));

  // Every text on the page that has no translation in the chosen language, for checking.
  function untranslated() {
    const missing = new Set();
    areas.forEach(area => {
      const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node.nodeType === Node.TEXT_NODE) {
          const seen = shownTexts.get(node);
          if (!skipped(node.parentElement) && node.nodeValue.trim() && !translate(seen ? seen.source : node.nodeValue).known) missing.add(node.nodeValue.trim());
        } else {
          Object.values(shownAttributes.get(node) || {}).forEach(a => { if (!translate(a.source).known) missing.add(a.source); });
        }
      }
    });
    return Array.from(missing);
  }

  let remembered = null;
  try { remembered = localStorage.getItem(CHOICE_KEY); } catch (e) {}
  const asked = new URLSearchParams(location.search).get('lang');
  show(LANGUAGES[asked] ? asked : remembered);
  window.YingrigLanguages = { choose, untranslated, get current() { return language; } };
})();
