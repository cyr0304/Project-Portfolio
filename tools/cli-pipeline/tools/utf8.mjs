#!/usr/bin/env node
import { readFileSync, writeFileSync, appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const hasBom = bytes => bytes.subarray(0, 3).equals(BOM);

function decode(bytes) {
  const body = hasBom(bytes) ? bytes.subarray(3) : bytes;
  // Preserve a second U+FEFF: only the first byte-order mark is metadata.
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body);
}

function encode(text) {
  if (typeof text !== 'string') throw new TypeError('Text must be a string');
  const bytes = Buffer.from(text, 'utf8');
  if (new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) !== text) {
    throw new TypeError('Text contains an unpaired surrogate; UTF-8 would lose data');
  }
  return bytes;
}

// Synchronous helpers. Invalid UTF-8 fails instead of inserting U+FFFD.
export function readText(filename) {
  return decode(readFileSync(filename));
}

export function writeText(filename, text, { bom = true } = {}) {
  const body = encode(text);
  writeFileSync(filename, bom ? Buffer.concat([BOM, body]) : body);
}

export function readJson(filename) {
  return JSON.parse(readText(filename));
}

export function writeJson(filename, value, options = {}) {
  const text = JSON.stringify(value, null, 2);
  if (text === undefined) throw new TypeError('Value is not JSON serializable');
  writeText(filename, text + '\n', options);
}

// A new/empty JSONL file gets one BOM by default. Existing bytes (including
// their BOM choice and line endings) are preserved; no mid-file BOM is added.
// Single-writer helper, like appendFileSync; concurrent writers need a lock.
export function appendJsonl(filename, value, { bom = true } = {}) {
  const text = JSON.stringify(value);
  if (text === undefined) throw new TypeError('Value is not JSON serializable');
  const line = encode(text + '\n');
  let previous;
  try { previous = readFileSync(filename); }
  catch (error) { if (error.code !== 'ENOENT') throw error; previous = Buffer.alloc(0); }
  const existing = decode(previous);
  if (previous.length === 0) {
    writeFileSync(filename, bom ? Buffer.concat([BOM, line]) : line);
  } else {
    const separator = existing.length && !existing.endsWith('\n') ? Buffer.from('\n') : Buffer.alloc(0);
    appendFileSync(filename, Buffer.concat([separator, line]));
  }
}

export function checkEncoding(filename) {
  const bytes = readFileSync(filename);
  try {
    const text = decode(bytes);
    const encoded = Buffer.concat([hasBom(bytes) ? BOM : Buffer.alloc(0), encode(text)]);
    const lossless = bytes.equals(encoded);
    return { encoding: lossless ? (hasBom(bytes) ? 'UTF-8-BOM' : 'UTF-8') : '\u5176\u4ed6', lossless };
  } catch {
    return { encoding: '\u5176\u4ed6', lossless: false };
  }
}

function difference(expected, actual) {
  let index = 0;
  while (index < expected.length && index < actual.length && expected[index] === actual[index]) index++;
  return `first differing UTF-16 index=${index}; expected=${JSON.stringify(expected)}; actual=${JSON.stringify(actual)}`;
}

// PowerShell 5.1 may strip embedded quotes or alter native arguments before
// Node receives argv. --check-eq verifies the RECEIVED string, not shell input.
// Verified on this host: the acceptance string retains Chinese and emoji but
// loses both U+0022 quotes around x before entering Node. Therefore acceptance
// case 5 uses the allowed equivalent below instead of trusting that shell argv:
// node tools\encoding-selftest.mjs --case roundtrip
// Its Unicode fixture lives in Node and bypasses shell/code-page conversion.
export function main(args = process.argv.slice(2)) {
  try {
    if (args.length !== 2 || !['--check', '--check-eq'].includes(args[0])) {
      throw new Error('Usage: node tools/utf8.mjs --check <file> | --check-eq <string>');
    }
    if (args[0] === '--check') {
      const result = checkEncoding(args[1]);
      console.log(`${result.encoding}; lossless=${result.lossless}`);
      return result.lossless ? 0 : 1;
    }
    const directory = mkdtempSync(path.join(tmpdir(), 'utf8-check-'));
    try {
      const filename = path.join(directory, 'roundtrip.txt');
      writeText(filename, args[1]);
      const actual = readText(filename);
      if (actual !== args[1]) {
        console.error(`FAIL ${difference(args[1], actual)}`);
        return 1;
      }
      console.log('PASS --check-eq (received argv equals read-back text)');
      return 0;
    } finally {
      if (path.dirname(path.resolve(directory)) !== path.resolve(tmpdir()) || !path.basename(directory).startsWith('utf8-check-')) {
        throw new Error('Unsafe temporary cleanup path');
      }
      rmSync(directory, { recursive: true, force: true });
    }
  } catch (error) {
    console.error(`utf8: ${error.message}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
