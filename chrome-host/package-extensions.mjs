#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
mkdirSync(distDir, { recursive: true });

function walkFiles(dir, baseDir = dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath, baseDir));
    } else if (entry.isFile()) {
      const relPosix = path.relative(baseDir, fullPath).split(path.sep).join('/');
      results.push({ fullPath, name: relPosix });
    }
  }
  return results;
}

function toDosTimeDate(mtime) {
  const year = Math.max(1980, mtime.getFullYear());
  const dosDate = ((year - 1980) << 9) | ((mtime.getMonth() + 1) << 5) | mtime.getDate();
  const dosTime = (mtime.getHours() << 11) | (mtime.getMinutes() << 5) | (mtime.getSeconds() >> 1);
  return { dosTime, dosDate };
}

function zipFolder(srcDir, outZip) {
  if (!existsSync(srcDir)) throw new Error(`Missing directory: ${srcDir}`);
  const files = walkFiles(srcDir);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { fullPath, name } of files) {
    const rawBuf = readFileSync(fullPath);
    const deflated = zlib.deflateRawSync(rawBuf);
    const useDeflate = deflated.length < rawBuf.length;
    const dataBuf = useDeflate ? deflated : rawBuf;
    const method = useDeflate ? 8 : 0;
    const crc = zlib.crc32(rawBuf) >>> 0;
    const { dosTime, dosDate } = toDosTimeDate(statSync(fullPath).mtime);
    const nameBuf = Buffer.from(name, 'utf8');

    const localHdr = Buffer.alloc(30);
    localHdr.writeUInt32LE(0x04034b50, 0);
    localHdr.writeUInt16LE(20, 4);
    localHdr.writeUInt16LE(0x0800, 6);
    localHdr.writeUInt16LE(method, 8);
    localHdr.writeUInt16LE(dosTime, 10);
    localHdr.writeUInt16LE(dosDate, 12);
    localHdr.writeUInt32LE(crc, 14);
    localHdr.writeUInt32LE(dataBuf.length >>> 0, 18);
    localHdr.writeUInt32LE(rawBuf.length >>> 0, 22);
    localHdr.writeUInt16LE(nameBuf.length, 26);
    localHdr.writeUInt16LE(0, 28);

    const centralHdr = Buffer.alloc(46);
    centralHdr.writeUInt32LE(0x02014b50, 0);
    centralHdr.writeUInt16LE(0x0314, 4); // Unix POSIX + PKZIP 2.0
    centralHdr.writeUInt16LE(20, 6);
    centralHdr.writeUInt16LE(0x0800, 8);
    centralHdr.writeUInt16LE(method, 10);
    centralHdr.writeUInt16LE(dosTime, 12);
    centralHdr.writeUInt16LE(dosDate, 14);
    centralHdr.writeUInt32LE(crc, 16);
    centralHdr.writeUInt32LE(dataBuf.length >>> 0, 20);
    centralHdr.writeUInt32LE(rawBuf.length >>> 0, 24);
    centralHdr.writeUInt16LE(nameBuf.length, 28);
    centralHdr.writeUInt16LE(0, 30);
    centralHdr.writeUInt16LE(0, 32);
    centralHdr.writeUInt16LE(0, 34);
    centralHdr.writeUInt16LE(0, 36);
    centralHdr.writeUInt32LE(0, 38);
    centralHdr.writeUInt32LE(offset >>> 0, 42);

    localParts.push(localHdr, nameBuf, dataBuf);
    centralParts.push(centralHdr, nameBuf);
    offset += localHdr.length + nameBuf.length + dataBuf.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length >>> 0, 12);
  eocd.writeUInt32LE(offset >>> 0, 16);
  eocd.writeUInt16LE(0, 20);

  writeFileSync(outZip, Buffer.concat([...localParts, centralBuf, eocd]));
}

const chromeZip = path.join(distDir, 'antigravity-operator-chrome.zip');
const firefoxZip = path.join(distDir, 'antigravity-operator-firefox.zip');

function syncSharedUltraDom() {
  const sharedPath = path.join(rootDir, 'shared', 'ultra-dom.mjs');
  const raw = readFileSync(sharedPath, 'utf8');
  const banner = '// AUTO-GENERATED from shared/ultra-dom.mjs — do not edit directly.\n';

  // Chrome MV3 ESM module
  writeFileSync(path.join(rootDir, 'extension', 'ultra-dom.js'), banner + raw, 'utf8');

  // Firefox MV2 classic background script
  const classic = raw.replace(/^export\s+function\s+collectUltraFrame/m, 'function collectUltraFrame');
  writeFileSync(
    path.join(rootDir, 'firefox-extension', 'ultra-dom.js'),
    `${banner}${classic}\nglobalThis.collectUltraFrame = collectUltraFrame;\n`,
    'utf8'
  );
}

syncSharedUltraDom();
zipFolder(path.join(rootDir, 'extension'), chromeZip);
zipFolder(path.join(rootDir, 'firefox-extension'), firefoxZip);

console.log('PACKAGED_OK:', { chromeZip, firefoxZip });
