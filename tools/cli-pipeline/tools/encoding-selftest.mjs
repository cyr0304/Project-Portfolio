#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { readText, writeText, readJson, writeJson, appendJsonl, checkEncoding } from './utf8.mjs';

const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const fixture = '\u4e2d\u6587 "x" \'y\' \\ %PATH% 100% & \u{1f600}\r\n\u7b2c\u4e8c\u884c\n\u7ed3\u5c3e  ';
const cli = fileURLToPath(new URL('./utf8.mjs', import.meta.url));

function main(args = process.argv.slice(2)) {
  const roundtripOnly = args.length === 2 && args[0] === '--case' && args[1] === 'roundtrip';
  if (args.length && !roundtripOnly) {
    console.error('Usage: node tools/encoding-selftest.mjs [--case roundtrip]');
    return 1;
  }
  const directory = mkdtempSync(path.join(tmpdir(), 'encoding-selftest-'));
  let passed = 0;
  const failures = [];
  const test = (name, operation) => {
    try { operation(); passed++; console.log(`PASS ${name}`); }
    catch (error) { failures.push(name); console.error(`FAIL ${name}: ${error.stack || error.message}`); }
  };
  const run = argv => {
    const result = spawnSync(process.execPath, [cli, ...argv], { shell: false, windowsHide: true, encoding: 'utf8' });
    if (result.error) throw result.error;
    return result;
  };
  try {
    const chinese = path.join(directory, '\u4e2d\u6587 \u76ee\u5f55 \u{1f600} % &');
    mkdirSync(chinese);
    const filename = path.join(chinese, '\u4e2d\u6587\u6587\u4ef6.txt');
    test('roundtrip', () => {
      for (const text of [fixture, '', '\ufeff' + fixture]) {
        writeText(filename, text);
        assert.deepEqual(readFileSync(filename), Buffer.concat([BOM, Buffer.from(text, 'utf8')]));
        assert.equal(readText(filename), text);
        // A leading U+FEFF without a metadata BOM is indistinguishable from BOM.
        if (!text.startsWith('\ufeff')) {
          writeText(filename, text, { bom: false });
          assert.deepEqual(readFileSync(filename), Buffer.from(text, 'utf8'));
          assert.equal(readText(filename), text);
        }
      }
    });
    if (!roundtripOnly) {
      test('JSON BOM and no-BOM exact bytes and values', () => {
        const value = { text: fixture, path: filename, nested: ['\u4e2d\u6587', null, 42] };
        for (const bom of [true, false]) {
          if (bom) writeJson(filename, value);
          else writeJson(filename, value, { bom: false });
          assert.deepEqual(readFileSync(filename), Buffer.concat([bom ? BOM : Buffer.alloc(0), Buffer.from(JSON.stringify(value, null, 2) + '\n')]));
          assert.deepEqual(readJson(filename), value);
        }
      });
      test('JSONL new file defaults to one BOM and preserves previous rows', () => {
        const jsonl = path.join(chinese, '\u8bb0\u5f55.jsonl');
        const a = { text: fixture }, b = { path: filename };
        appendJsonl(jsonl, a);
        const first = Buffer.concat([BOM, Buffer.from(JSON.stringify(a) + '\n')]);
        assert.deepEqual(readFileSync(jsonl), first);
        appendJsonl(jsonl, b);
        assert.deepEqual(readFileSync(jsonl), Buffer.concat([first, Buffer.from(JSON.stringify(b) + '\n')]));
        assert.deepEqual(readText(jsonl).trimEnd().split('\n').map(line => JSON.parse(line)), [a, b]);
      });
      test('JSONL existing BOM/no-BOM and missing final newline', () => {
        const a = { text: fixture }, b = { second: fixture };
        for (const bom of [true, false]) {
          for (const ending of ['', '\n', '\r\n']) {
            const first = Buffer.concat([bom ? BOM : Buffer.alloc(0), Buffer.from(JSON.stringify(a) + ending)]);
            writeFileSync(filename, first);
            appendJsonl(filename, b);
            assert.deepEqual(readFileSync(filename), Buffer.concat([first, Buffer.from((ending ? '' : '\n') + JSON.stringify(b) + '\n')]));
            assert.deepEqual(readText(filename).trimEnd().split(/\r?\n/).map(line => JSON.parse(line)), [a, b]);
          }
        }
      });
      test('JSONL empty/BOM-only files and explicit no-BOM creation', () => {
        for (const initial of [Buffer.alloc(0), BOM]) {
          writeFileSync(filename, initial);
          appendJsonl(filename, { text: fixture });
          assert.deepEqual(readFileSync(filename), Buffer.concat([BOM, Buffer.from(JSON.stringify({ text: fixture }) + '\n')]));
        }
        const plain = path.join(chinese, 'plain.jsonl');
        appendJsonl(plain, fixture, { bom: false });
        appendJsonl(plain, fixture);
        assert.deepEqual(readFileSync(plain), Buffer.from((JSON.stringify(fixture) + '\n').repeat(2)));
      });
      test('invalid UTF-8 rejected; append leaves original bytes intact', () => {
        for (const invalid of [[0xff], [0xc0, 0xaf], [0xe4, 0xb8], [0xed, 0xa0, 0x80], [0xff, 0xfe, 0x2d, 0x4e]]) {
          const bytes = Buffer.from(invalid);
          writeFileSync(filename, bytes);
          assert.throws(() => readText(filename));
          assert.throws(() => appendJsonl(filename, fixture));
          assert.deepEqual(readFileSync(filename), bytes);
          assert.deepEqual(checkEncoding(filename), { encoding: '\u5176\u4ed6', lossless: false });
        }
      });
      test('unpaired surrogate write rejected without overwriting', () => {
        writeText(filename, fixture);
        const original = readFileSync(filename);
        assert.throws(() => writeText(filename, '\ud800'), /surrogate/);
        assert.deepEqual(readFileSync(filename), original);
      });
      test('non-JSON values rejected without overwriting', () => {
        writeText(filename, fixture);
        const original = readFileSync(filename);
        for (const write of [writeJson, appendJsonl]) {
          assert.throws(() => write(filename, undefined));
          assert.throws(() => write(filename, 1n));
          assert.deepEqual(readFileSync(filename), original);
        }
      });
      test('check CLI BOM/no-BOM/empty/invalid encoding and status', () => {
        for (const [bytes, encoding, lossless] of [
          [BOM, 'UTF-8-BOM', true], [Buffer.alloc(0), 'UTF-8', true],
          [Buffer.concat([BOM, Buffer.from(fixture)]), 'UTF-8-BOM', true],
          [Buffer.from(fixture), 'UTF-8', true], [Buffer.from([0xff]), '\u5176\u4ed6', false],
        ]) {
          writeFileSync(filename, bytes);
          assert.deepEqual(checkEncoding(filename), { encoding, lossless });
          const result = run(['--check', filename]);
          assert.equal(result.status, lossless ? 0 : 1, result.stderr);
          assert.ok(result.stdout.includes(encoding));
          assert.ok(result.stdout.includes(`lossless=${lossless}`));
        }
      });
      test('check-eq CLI preserves Chinese/quotes/backslashes/%/&/emoji via argv array', () => {
        for (const text of [fixture, '', '\ufeff' + fixture]) {
          const probe = spawnSync(process.execPath, ['-e', 'process.stdout.write(JSON.stringify(process.argv[1]))', text], { shell: false, windowsHide: true, encoding: 'utf8' });
          if (probe.error) throw probe.error;
          assert.equal(probe.status, 0, probe.stderr);
          assert.equal(JSON.parse(probe.stdout), text, 'child must receive the complete original argument');
          const result = run(['--check-eq', text]);
          assert.equal(result.status, 0, result.stderr);
          assert.match(result.stdout, /PASS --check-eq/);
        }
      });
      test('CLI rejects missing/extra arguments and missing file', () => {
        for (const argv of [[], ['--check'], ['--unknown', filename], ['--check-eq', fixture, 'extra'], ['--check', path.join(directory, 'missing')]]) {
          const result = run(argv);
          assert.equal(result.status, 1);
          assert.match(result.stderr, /utf8:/);
        }
      });
    }
  } finally {
    if (path.dirname(path.resolve(directory)) !== path.resolve(tmpdir()) || !path.basename(directory).startsWith('encoding-selftest-')) {
      throw new Error('Unsafe temporary cleanup path');
    }
    rmSync(directory, { recursive: true, force: true });
  }
  if (failures.length) { console.error(`FAILED (${failures.length}): ${failures.join(', ')}`); return 1; }
  console.log(`ALL PASS (${passed} checks)`);
  return 0;
}

try { process.exitCode = main(); }
catch (error) { console.error(`FAIL setup/cleanup: ${error.stack || error.message}`); process.exitCode = 1; }
