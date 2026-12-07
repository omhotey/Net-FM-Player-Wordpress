const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../assets/net-fm-player.js'), 'utf8');
function extract(name) {
  const start = source.indexOf('    function ' + name + '(');
  const end = source.indexOf('\n    function ', start + 1);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end);
}
const context = vm.createContext({ TextDecoder, Uint8Array });
vm.runInContext(extract('repairMetadataEncoding') + '\n' + extract('decodeIcy'), context);
const real = "StreamTitle='Евротур - приход от травки';";
assert.equal(context.decodeIcy(new TextEncoder().encode(real)), real);
assert.equal(context.decodeIcy(Uint8Array.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2])), 'Привет');
const cp1251 = Uint8Array.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]);
const mojibake = new TextDecoder('windows-1252').decode(cp1251);
assert.equal(context.decodeIcy(new TextEncoder().encode(mojibake)), 'Привет');
assert.equal(context.decodeIcy(new TextEncoder().encode("Guns N' Roses")), "Guns N' Roses");
console.log('ICY UTF-8, Windows-1251 and conservative mojibake repair checks passed');
