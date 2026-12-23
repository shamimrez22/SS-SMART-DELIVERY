import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const root = process.cwd();
const distDir = path.join(root, 'dist');
const pluginSrc = path.join(root, 'wordpress-plugin', 'ss-smart-delivery');
const outDir = path.join(root, 'wp-build');
const stagedPlugin = path.join(outDir, 'ss-smart-delivery');
const zipOut = path.join(root, 'ss-smart-delivery-wordpress.zip');

if (!fs.existsSync(distDir)) {
  console.error('dist/ not found. Run "npm run build" first.');
  process.exit(1);
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(stagedPlugin, { recursive: true });
fs.cpSync(pluginSrc, stagedPlugin, { recursive: true });
fs.cpSync(distDir, path.join(stagedPlugin, 'app'), { recursive: true });

try {
  if (fs.existsSync(zipOut)) fs.unlinkSync(zipOut);
  execSync(`cd "${outDir}" && zip -r "${zipOut}" ss-smart-delivery`, { stdio: 'inherit' });
  console.log(`\nWordPress Plugin ZIP ready: ${zipOut}`);
} catch {
  console.log(
    `\nStaged WordPress plugin folder ready at: ${stagedPlugin}\nCompress the "ss-smart-delivery" folder into a .zip to upload in WordPress Plugins > Add New > Upload Plugin.`
  );
}
