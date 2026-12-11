/* global __dirname */
const path = require('node:path');
const Jimp = require('jimp-compact');

const source = process.argv[2] || '/tmp/mvicon/source.jpg';
const assetsDir = path.join(__dirname, '..', 'assets', 'images');
const BG = 0x101A16FF;
const TRANSPARENT = 0x00000000;

async function sized(image, file, size) {
  const copy = image.clone().resize(size, size, Jimp.RESIZE_BICUBIC);
  await copy.writeAsync(path.join(assetsDir, file));
}

async function blank(size, color) {
  return Jimp.create(size, size, color);
}

async function paste(target, sourceImage, x, y) {
  // jimp-compact composite() needs a callback shape this version dislikes; copy pixels directly.
  const src = sourceImage.bitmap;
  const dst = target.bitmap;
  for (let row = 0; row < src.height; row += 1) {
    const srcRow = row * src.width * 4;
    const dstRow = (y + row) * dst.width * 4 + x * 4;
    src.data.copy(dst.data, dstRow, srcRow, srcRow + src.width * 4);
  }
  return target;
}

(async () => {
  const icon = await Jimp.read(source);
  icon.resize(1024, 1024, Jimp.RESIZE_BICUBIC);
  await icon.writeAsync(path.join(assetsDir, 'icon.png'));

  const adaptive = await blank(1024, BG);
  await paste(adaptive, icon.clone().resize(676, 676, Jimp.RESIZE_BICUBIC), 174, 174);
  await adaptive.writeAsync(path.join(assetsDir, 'adaptive-icon.png'));

  const splash = await blank(1024, TRANSPARENT);
  await paste(splash, icon.clone().resize(512, 512, Jimp.RESIZE_BICUBIC), 256, 256);
  await splash.writeAsync(path.join(assetsDir, 'splash-icon.png'));

  await sized(icon, 'splash-mark.png', 512);
  for (const [file, size] of [
    ['icon-1024.png', 1024], ['icon-512.png', 512], ['icon-192.png', 192],
    ['icon-144.png', 144], ['icon-96.png', 96], ['icon-72.png', 72],
    ['icon-48.png', 48],
  ]) {
    await sized(icon, file, size);
  }
  console.log('icon files written');
})().catch((error) => { console.error(error); process.exit(1); });
