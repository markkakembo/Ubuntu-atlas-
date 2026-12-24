import { mkdirSync, readFileSync, writeFileSync, copyFileSync, readdirSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'

// Use an allowlist. Never deploy a checkout, its .git directory, or a partial download.
const files = ['index.html','quality.html','quality.js','coverage.js','hex-map.html','checks.html','checks.js','shell.css','atlas.css','atlas.js','logic.js','icon.svg',
  'icon-192.png','icon-512.png','manifest.webmanifest','LICENSE']
for (const folder of ['data','i18n','flags','js']) {
  mkdirSync('dist/'+folder,{recursive:true})
  for (const name of readdirSync(folder).sort()) {
    if (name.endsWith({flags:'.svg',js:'.js'}[folder]||'.json')) files.push(folder+'/'+name)
  }
}
if (existsSync('dist/data/hexes.json') && !files.includes('data/hexes.json'))
  throw Error('Stale hex grid in dist. Build in a fresh checkout.')
const worker=readFileSync('sw.js','utf8')
const hash=createHash('sha256').update(worker)
for (const file of files) {
  hash.update(file).update(readFileSync(file))
  copyFileSync(file,'dist/'+file)
}
// The street map's drawing library, from the version pinned in package-lock.json.
mkdirSync('dist/vendor/maplibre',{recursive:true})
const vendor=['dist/maplibre-gl.mjs','dist/maplibre-gl-worker.mjs','dist/maplibre-gl.css','LICENSE.txt']
for (const file of vendor) copyFileSync('node_modules/maplibre-gl/'+file,'dist/vendor/maplibre/'+file.split('/').at(-1))
const version=hash.digest('hex').slice(0,20)
const flags=files.filter(path=>path.startsWith('flags/'))
writeFileSync('dist/sw.js',worker.replace("const version = 'development'", "const version = '"+version+"'")
  .replace('const flags = []','const flags = '+JSON.stringify(flags)))
console.log('Built',files.length+vendor.length+1,'files in dist. Cache version',version)
