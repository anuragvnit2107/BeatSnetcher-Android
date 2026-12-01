import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const distDir = path.join(root, 'dist');
const androidAssetsDir = path.join(root, 'android', 'app', 'src', 'main', 'assets');
const publicDir = path.join(root, 'public');
const resDir = path.join(root, 'android', 'app', 'src', 'main', 'res');

if (!fs.existsSync(distDir)) {
  console.error('dist/ folder not found. Run "npm run build" first.');
  process.exit(1);
}

fs.rmSync(androidAssetsDir, { recursive: true, force: true });
fs.mkdirSync(androidAssetsDir, { recursive: true });
fs.cpSync(distDir, androidAssetsDir, { recursive: true, force: true });

// Copy BeatSnetcher launcher icons into Android mipmap folders
const mipmapFolders = [
  'mipmap-mdpi',
  'mipmap-hdpi',
  'mipmap-xhdpi',
  'mipmap-xxhdpi',
  'mipmap-xxxhdpi',
];
const icon192 = path.join(publicDir, 'pwa-192x192.png');
const icon512 = path.join(publicDir, 'pwa-512x512.png');

for (const folder of mipmapFolders) {
  const targetDir = path.join(resDir, folder);
  fs.mkdirSync(targetDir, { recursive: true });
  const srcIcon = folder === 'mipmap-xxxhdpi' && fs.existsSync(icon512) ? icon512 : icon192;
  if (fs.existsSync(srcIcon)) {
    fs.copyFileSync(srcIcon, path.join(targetDir, 'ic_launcher.png'));
    fs.copyFileSync(srcIcon, path.join(targetDir, 'ic_launcher_round.png'));
  }
}

console.log('Synced BeatSnetcher web build & launcher icons into android/app/src/main/');
