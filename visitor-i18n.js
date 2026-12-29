'use strict';

// Only the visitor site loads this module. The default Chinese view needs no new data.
window.visitorI18n = (() => {
  const key = 'aoi-visitor-lang';
  function language() {
    const lang = new URL(location.href).searchParams.get('lang');
    if (lang === 'en' || lang === 'zh') {
      try { localStorage.setItem(key, lang); } catch { /* private browsing */ }
      return lang;
    }
    try { return localStorage.getItem(key) === 'en' ? 'en' : 'zh'; }
    catch { return 'zh'; }
  }
  const english = language() === 'en';
  let content;
  function load() {
    if (!content) content = fetch('./english.json', {credentials:'omit', cache:'no-cache'})
      .then(response => {
        if (!response.ok) throw new Error('English content is unavailable.');
        return response.json();
      }).catch(error => { content = null; throw error; });
    return content;
  }
  async function localize(snapshot) {
    if (!english) return snapshot;
    const translated = await load();
    const problems = snapshot.problems.map(p => {
      const t = translated.problems[p.label];
      if (!t?.title || t.sections?.length !== p.sections.length || t.samples?.length !== p.samples.length ||
          (p.review && !t.review)) throw new Error('Incomplete English content for ' + p.label);
      const result = {...p, zhTitle:p.title, title:t.title, sections:t.sections,
        samples:p.samples.map((sample,i) => ({...sample, explanation:t.samples[i]}))};
      // Never import links, samples, submissions or visibility flags from a translation.
      result.automatic = t.automatic;
      if (p.review) result.review = {...p.review, markdown:t.review, guide:t.guide, edited:t.edited};
      if (p.source) result.source = {...p.source, title:t.source.title, id:t.source.id};
      return result;
    });
    return {...snapshot, problems};
  }
  async function translateArticle(original, id) {
    if (!english) return original;
    const body = (await load()).articles[id];
    if (typeof body !== 'string') throw new Error('Missing article translation.');
    return body;
  }
  return Object.freeze({isEnglish:() => english, localize, translateArticle});
})();
