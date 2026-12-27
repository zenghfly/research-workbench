(() => {
  'use strict';
  const greek = {α:'alpha',β:'beta',γ:'gamma',δ:'delta',κ:'kappa'};
  function normalize(value) {
    return String(value ?? '').normalize('NFKC')
      .replace(/\bp[-‐‑–]?(ERK|AKT|MEK|JNK|STAT[1-6])(?=[^A-Za-z]|$)/g, 'phospho-$1')
      .replace(/\bphosphorylated[\s-]+/gi, 'phospho-')
      .toLowerCase().replace(/[αβγδκ]/g, ch=>greek[ch])
      .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  }

  function compile(raw) {
    const phrase = normalize(raw);
    const words = [...new Set(phrase.match(/[a-z0-9]+|[\p{Script=Han}]+|[^\s\p{Script=Han}a-z0-9]+/gu) || [])];
    const roman = /^[a-z0-9]+$/;
    const terms = words.map(word => {
      if (!roman.test(word)) return text => text.includes(word);
      const family = /^(?:erk|mek|jnk|akt)$/.test(word) ? '[123]?' : '';
      const plural = /^[a-z]{4,}$/.test(word) ? 's?' : '';
      const pattern = new RegExp('(?:^|[^a-z0-9])' + word + family + plural + '(?![a-z0-9])');
      return text => pattern.test(text);
    });
    return {phrase, words, matches: text => (terms.length > 0 || !String(raw ?? '').trim()) && terms.every(match=>match(text)), terms};
  }

  function decode(text) {
    try { return decodeURIComponent(text); } catch { return text; }
  }

  function reference(raw) {
    const value = String(raw ?? '').normalize('NFKC').trim();
    let match = /^(?:PMID\s*[:#]?\s*|https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/)([1-9]\d{0,8})(?:\/?(?:[?#]\S*)?)$/i.exec(value);
    if (match) return {kind:'pmid', id:match[1]};
    match = /^(?:(?:PMCID\s*:\s*)?|https?:\/\/(?:pmc\.ncbi\.nlm\.nih\.gov\/articles\/|www\.ncbi\.nlm\.nih\.gov\/pmc\/articles\/|europepmc\.org\/articles\/))(PMC[1-9]\d*)(?:\/?(?:[?#]\S*)?)$/i.exec(value);
    if (match) return {kind:'pmcid', id:match[1].toUpperCase()};
    const identifier = /^https?:\/\/(?:dx\.)?doi\.org\//i.test(value) ? value.split(/[?#]/,1)[0] : value;
    const doi = decode(identifier.replace(/^(?:doi\s*:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i,''));
    if (/^10\.\d{4,9}\/[^\s]+$/i.test(doi)) return {kind:'doi', id:doi.toLowerCase()};
    return null;
  }

  function references(...values) {
    const ids = new Set();
    for (const raw of values) {
      const found = reference(raw);
      if (found) ids.add(found.kind + ':' + found.id);
    }
    return ids;
  }

  // Only values are searchable. JSON field names are implementation details.
  function valueText(value) {
    if (value == null || typeof value === 'boolean') return '';
    if (typeof value !== 'object') return String(value);
    return Object.values(value).map(valueText).join(' ');
  }

  window.WBCatalogMatch = Object.freeze({normalize, compile, reference, references, valueText});
})();

