
(() => {
  'use strict';

  const lookup = JSON.parse(document.getElementById('wb-asset-offsets').textContent);
  // workbench.http-assets/v1. The web edition stores compact metadata under
  // the same document IDs. An img or a user-initiated read fetches the bytes.
  const http = !!document.querySelector('meta[name="workbench-delivery"][content="http-cas"]');
  const catalogs = new Map();
  function webCatalog(id, node) {
    if (!catalogs.has(id)) catalogs.set(id, JSON.parse(node.textContent));
    return catalogs.get(id);
  }

  const part = (node, offset, length) => {
    const child = node.firstChild;
    if (child instanceof Text && child === node.lastChild) return child.substringData(offset,length);
    return node.textContent.slice(offset,offset + length);
  };

  function get(id, key) {
    const node = document.getElementById(id);
    const record = lookup[id];
    if (!node || !record || !Object.hasOwn(record,key)) return undefined;
    if (http) return webCatalog(id, node)[key];
    const [offset,length] = record[key];
    try {
      const entry = JSON.parse('{' + part(node, offset, length) + '}');
      if (Object.hasOwn(entry,key)) return entry[key];
    } catch {
      // Allow older manual edits of the embedded data to remain readable.
    }
    return JSON.parse(node.textContent)[key];
  }

  window.WBEmbeddedAsset = Object.freeze({
    get,
    imageURL(value) {
      return typeof value === 'string' && (/^data:image\/(?:png|jpeg|webp|gif|bmp);base64,/i.test(value) ||
        (http && /^\/assets\/cas\/[a-f0-9]{64}\.(?:png|jpeg|webp|gif|bmp)$/.test(value)));
    },
    async readBlob(file, signal) {
      if (http && file.url) {
        if (!/^\/assets\/cas\/[a-f0-9]{64}\.[a-z0-9]+$/.test(file.url)) throw Error('资源地址无效。');
        const response = await fetch(file.url, {signal, mode:'same-origin', redirect:'error'});
        if (!response.ok) throw Error('资料暂时无法获取，请重试。');
        return new Blob([await response.blob()], {type:file.mime});
      }
      const bytes = Uint8Array.from(atob(file.base64 ?? file.data), char => char.charCodeAt(0));
      return new Blob([bytes], {type:file.mime});
    },
    has: (id, key) => Boolean(lookup[id] && Object.hasOwn(lookup[id],key)),
  });
})();
