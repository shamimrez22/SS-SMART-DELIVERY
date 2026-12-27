import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const root = process.cwd();
const distDir = path.join(root, 'dist');
const pluginSrc = path.join(root, 'wordpress-plugin', 'ss-smart-delivery');
const rootAppDir = path.join(root, 'app');
const outDir = path.join(root, 'wp-build');
const stagedPlugin = path.join(outDir, 'ss-smart-delivery');
const zipOut = path.join(root, 'ss-smart-delivery-wordpress.zip');

if (!fs.existsSync(distDir)) {
  console.error('dist/ not found. Run "npm run build" first.');
  process.exit(1);
}

// Exclude unused chat-attachment screenshots so the GitHub/WordPress ZIP stays small & fast
const shouldCopy = (src) => {
  const rel = path.relative(distDir, src).replace(/\\/g, '/');
  if (rel === 'assets/aistudio' || rel.startsWith('assets/aistudio/')) {
    return false;
  }
  if (rel === '.htaccess' || rel === '.assetsignore') {
    return false;
  }
  return true;
};

// Rewrite root-relative "/src/assets/" inside the built bundle copy ONLY so fallback images work
// cleanly in WordPress plugin folders & hosting subfolders without modifying any source files.
function patchBuiltAssetPaths(appDir) {
  const assetsDir = path.join(appDir, 'assets');
  if (!fs.existsSync(assetsDir)) return;
  for (const file of fs.readdirSync(assetsDir)) {
    if (!file.endsWith('.js')) continue;
    const full = path.join(assetsDir, file);
    const content = fs.readFileSync(full, 'utf8');
    if (content.includes('"/src/assets/') || content.includes("'/src/assets/")) {
      const updated = content
        .replaceAll('"/src/assets/', '"./src/assets/')
        .replaceAll("'/src/assets/", "'./src/assets/");
      fs.writeFileSync(full, updated, 'utf8');
    }
  }
}

// Zero-dependency CRC32 & ZIP writer (works on Linux, macOS, Windows, and CI without `zip` binary)
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let k = 0; k < 8; k += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function collectFiles(dir, baseDir = dir, list = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, baseDir, list);
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).replace(/\\/g, '/');
      list.push({ full, rel });
    }
  }
  return list;
}

function createZipArchive(sourceFolder, zipPath, rootPrefix) {
  const files = collectFiles(sourceFolder);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { full, rel } of files) {
    const entryName = Buffer.from(`${rootPrefix}/${rel}`, 'utf8');
    const raw = fs.readFileSync(full);
    const compressed = zlib.deflateRawSync(raw, { level: 6 });
    const useDeflate = compressed.length < raw.length;
    const data = useDeflate ? compressed : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(data.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(entryName.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, entryName, data);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(data.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(entryName.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, entryName);
    offset += localHeader.length + entryName.length + data.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(files.length, 8);
  endRecord.writeUInt16LE(files.length, 10);
  endRecord.writeUInt32LE(centralBuf.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  fs.writeFileSync(zipPath, Buffer.concat([...localParts, centralBuf, endRecord]));
}

// 1. Update root /app/ so the raw GitHub ZIP works directly in BOTH WordPress AND any domain hosting
fs.rmSync(rootAppDir, { recursive: true, force: true });
fs.mkdirSync(rootAppDir, { recursive: true });
fs.cpSync(distDir, rootAppDir, { recursive: true, filter: shouldCopy });
patchBuiltAssetPaths(rootAppDir);

// 2. Stage standalone lightweight WordPress plugin ZIP
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(stagedPlugin, { recursive: true });
fs.cpSync(pluginSrc, stagedPlugin, { recursive: true });
fs.cpSync(rootAppDir, path.join(stagedPlugin, 'app'), { recursive: true });

if (fs.existsSync(zipOut)) fs.unlinkSync(zipOut);
createZipArchive(stagedPlugin, zipOut, 'ss-smart-delivery');

const sizeMb = (fs.statSync(zipOut).size / (1024 * 1024)).toFixed(2);
console.log(
  `\nReady!\n- Root pre-built folder: ${rootAppDir}\n- WordPress Plugin ZIP: ${zipOut} (${sizeMb} MB)`
);
