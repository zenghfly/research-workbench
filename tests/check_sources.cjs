// Syntax and embedded-asset checks. Never execute the scientific modules.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '../src');
const legacy = path.join(root,'legacy');
const inventory = JSON.parse(fs.readFileSync(path.join(legacy,'blocks.json'),'utf8')).blocks;
const html = fs.readFileSync(path.join(legacy,'index.template.html'),'utf8');
const catalogPages = JSON.parse(fs.readFileSync(path.join(legacy,'data/0134-result-manifest.json'),'utf8')).pages;
const ids = catalogPages.map(page=>page.id).sort();
const mounts = [...html.matchAll(/<section\b[^>]*\bdata-panel\b[^>]*>/g)]
  .map(tag=>/\bid="([^"]+)"/.exec(tag[0])?.[1]).sort();
if (new Set(ids).size !== ids.length || JSON.stringify(ids)!==JSON.stringify(mounts))
  throw new Error('Page registry does not match mounted panels.');
const sources = new Map();
let scripts = 0, datasets = 0, offsets = 0;

for (const match of html.matchAll(/<script\b([^>]*)>\s*(@@WORKBENCH_BLOCK_\d+@@)\s*<\/script>/gi)) {
  const [,attributes,marker] = match;
  const filename = path.join(legacy,inventory[marker]);
  const id = /\bid=["']([^"']+)["']/i.exec(attributes)?.[1];
  if (id) sources.set(id,filename);
  try {
    if (filename.endsWith('.json')) {
      JSON.parse(fs.readFileSync(filename,'utf8'));
      datasets++;
    } else if (filename.endsWith('.js')) {
      if (/\btype=["']module["']/i.test(attributes)) {
        const {spawnSync} = require('node:child_process');
        const check = spawnSync(process.execPath,['--input-type=module','--check'],{input:fs.readFileSync(filename)});
        if (check.status !== 0) throw new Error(check.stderr?.toString() || 'Module syntax check failed.');
      } else new vm.Script(fs.readFileSync(filename,'utf8'),{filename});
      scripts++;
    }
  } catch (error) { throw new Error(filename + ': ' + error.message); }
}
for (const filename of Object.values(inventory)) {
  if (filename.endsWith('.js') || filename.endsWith('.json')) {
    if (!fs.existsSync(path.join(legacy,filename))) throw new Error('Missing registered file: '+filename);
  }
}
if (datasets + scripts !== Object.values(inventory).filter(file=>/\.(js|json)$/.test(file)).length)
  throw new Error('A script or dataset in blocks.json was not validated.');
new vm.Script(fs.readFileSync(path.join(root,'platform-panel.js'),'utf8'),{filename:'platform-panel.js'});
let extensionScripts = 0;
const registryFile = path.join(root,'extensions.json');
if (fs.existsSync(registryFile)) {
  const registry = JSON.parse(fs.readFileSync(registryFile,'utf8'));
  if (registry.schema !== 'workbench.extensions/v1' || !Array.isArray(registry.modules))
    throw new Error('Invalid extension registry.');
  const extensionRoot = path.resolve(root,'extensions');
  const seen = new Set();
  for (const entry of registry.modules) {
    if (typeof entry !== 'string' || !/\.(js|css)$/.test(entry))
      throw new Error('Invalid extension asset: '+entry);
    const filename = fs.realpathSync(path.resolve(extensionRoot,entry));
    const relative = path.relative(extensionRoot,filename);
    if (relative.startsWith('..'+path.sep) || path.isAbsolute(relative) || seen.has(filename))
      throw new Error('Invalid or duplicate extension path: '+entry);
    seen.add(filename);
    if (entry.endsWith('.js')) {
      new vm.Script(fs.readFileSync(filename,'utf8'),{filename});
      extensionScripts++;
    }
  }
}
const catalog = JSON.parse(fs.readFileSync(sources.get('wb-asset-offsets'),'utf8'));
for (const [id,index] of Object.entries(catalog)) {
  // HTML parsing normalizes CRLF, and DOM substringData offsets are UTF-16.
  const text = fs.readFileSync(sources.get(id),'utf8').replace(/\r\n?/g,'\n');
  const expected = Object.keys(JSON.parse(text)).sort();
  if (JSON.stringify(expected) !== JSON.stringify(Object.keys(index).sort()))
    throw new Error('Embedded keys and lookup table disagree: '+id);
  for (const [key,[offset,length]] of Object.entries(index)) {
    const keys = Object.keys(JSON.parse('{'+text.slice(offset,offset+length)+'}'));
    if (keys.length!==1 || keys[0]!==key) throw new Error('Incorrect embedded range: '+id+' / '+key);
    offsets++;
  }
}
console.log('PASS',scripts+1+extensionScripts,'JS blocks,',datasets,'JSON datasets,',offsets,'embedded lookups');
