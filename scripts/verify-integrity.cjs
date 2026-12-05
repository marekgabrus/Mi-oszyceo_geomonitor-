const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const m = JSON.parse(fs.readFileSync(path.join(root, 'integrity-v1.0.1.json')));
const read = p => fs.readFileSync(path.join(root,p));
for (const f of m.files) {
  const b = read(f.path);
  const sha = crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
  if (b.length !== f.size || sha !== f.sha) throw new Error('Integrity failure: '+f.path);
}
execFileSync(process.execPath,[path.join(root,'scripts/restore-raster.cjs')],{stdio:'inherit'});
const r=m.restoredRaster, b=read(r.path);
if (b.length!==r.size || crypto.createHash('sha256').update(b).digest('hex')!==r.sha256) throw new Error('Restored raster failure');
function walk(dir) {
  return fs.readdirSync(path.join(root,dir),{withFileTypes:true}).flatMap(e=>{
    const p=dir+'/'+e.name;
    return e.isDirectory()?walk(p):[p];
  });
}
const expected=new Set([...m.files.filter(f=>f.path.startsWith('dist/')).map(f=>f.path),r.path]);
const actual=walk('dist');
if(actual.length!==expected.size || actual.some(p=>!expected.has(p))) throw new Error('Unexpected public files');
for(const p of actual) {
  if(p.endsWith('.json')) JSON.parse(read(p));
  if(p.endsWith('.js')) execFileSync(process.execPath,['--check',path.join(root,p)],{stdio:'inherit'});
}
console.log('PASS: '+expected.size+' publication files, raster SHA-256, JSON and JS syntax.');
