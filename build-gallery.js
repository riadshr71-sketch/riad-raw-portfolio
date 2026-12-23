// build-gallery.js
// Scanne le dossier /images (structure: images/<categorie>/<nom-album>/*.jpg),
// genere DEUX versions de chaque photo : une miniature legere (grille/apercu)
// et une version qualite complete (zoom plein ecran), puis genere gallery-data.js.
// Ce script tourne automatiquement a chaque deploiement Vercel — tu n'as rien a lancer toi-meme.

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const IMAGES_DIR = path.join(__dirname, 'images');
const OPTIMIZED_DIR = path.join(__dirname, 'optimized');
const OUTPUT_FILE = path.join(__dirname, 'gallery-data.js');
const VALID_EXT = ['.jpg', '.jpeg', '.png', '.webp'];
const VIDEO_EXT = ['.mp4', '.webm'];
// Videos : mets le fichier .mp4 dans le dossier de l'album, avec une image du meme nom
// (ex: raya.mp4 + raya.jpg) qui sert de miniature. La video est servie telle quelle (pas recompressee).

function isVideo(file) {
  return VIDEO_EXT.includes(path.extname(file).toLowerCase());
}

const FULL_WIDTH = 1600;
const FULL_QUALITY = 78;
const THUMB_WIDTH = 700;
const THUMB_QUALITY = 68;
const MINI_WIDTH = 300;   // toutes petites versions pour la mosaique du haut de page
const MINI_QUALITY = 60;

function isImage(file) {
  return VALID_EXT.includes(path.extname(file).toLowerCase());
}

function toWebPath(p) {
  return p.split(path.sep).join('/').replace(/ /g, '%20');
}

async function makeVersion(srcPath, destPath, width, quality) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  await sharp(srcPath)
    .rotate()
    .resize({ width, withoutEnlargement: true })
    .jpeg({ quality, mozjpeg: true })
    .toFile(destPath);
}

async function buildGallery() {
  const albums = [];

  if (!fs.existsSync(IMAGES_DIR)) {
    console.log('Aucun dossier images/ trouve — creation d\'une galerie vide.');
    fs.writeFileSync(OUTPUT_FILE, 'window.GALLERY = [];\n');
    return;
  }

  // ordre d'affichage des categories (les autres suivent par ordre alphabetique)
  const CATEGORY_ORDER = ['football', 'futsal', 'collaborations', 'graphisme', 'voyage'];
  const rank = (name) => { const i = CATEGORY_ORDER.indexOf(name); return i === -1 ? 999 : i; };
  const categories = fs.readdirSync(IMAGES_DIR, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));

  for (const catDir of categories) {
    const category = catDir.name;
    const categoryPath = path.join(IMAGES_DIR, category);

    const albumDirs = fs.readdirSync(categoryPath, { withFileTypes: true })
      .filter(d => d.isDirectory());

    for (const albumDir of albumDirs) {
      // titre affiche : " - " devient un vrai tiret long, espaces en trop retires
      const albumTitle = albumDir.name.replace(/ - /g, ' — ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/\s{2,}/g, ' ').trim();
      const albumPath = path.join(categoryPath, albumDir.name);

      const allFiles = fs.readdirSync(albumPath).sort();
      const videoFiles = allFiles.filter(isVideo);
      const videoBases = new Set(videoFiles.map(f => path.parse(f).name.toLowerCase()));
      const posterFiles = allFiles.filter(f => isImage(f) && videoBases.has(path.parse(f).name.toLowerCase()));
      const files = allFiles.filter(f => isImage(f) && !posterFiles.includes(f));
      const photos = [];  // qualite complete, pour le zoom plein ecran
      const thumbs = [];  // miniatures legeres, pour la grille et la vue album
      const minis = [];   // toutes petites, pour la mosaique de fond
      const videos = [];  // { src, poster }

      for (const file of videoFiles) {
        const base = path.parse(file).name;
        const posterFile = posterFiles.find(p => path.parse(p).name.toLowerCase() === base.toLowerCase());
        let poster = '', posterThumb = '';
        if (posterFile) {
          const srcPath = path.join(albumPath, posterFile);
          const fullRel = path.join('optimized', 'full', category, albumDir.name, base + '.jpg');
          const thumbRel = path.join('optimized', 'thumb', category, albumDir.name, base + '.jpg');
          try {
            await makeVersion(srcPath, path.join(__dirname, fullRel), FULL_WIDTH, FULL_QUALITY);
            await makeVersion(srcPath, path.join(__dirname, thumbRel), THUMB_WIDTH, THUMB_QUALITY);
            poster = toWebPath(fullRel);
            posterThumb = toWebPath(thumbRel);
          } catch (err) {
            console.error(`Erreur miniature ${srcPath}:`, err.message);
          }
        }
        videos.push({ src: toWebPath(path.join('images', category, albumDir.name, file)), poster, posterThumb });
      }

      for (const file of files) {
        const srcPath = path.join(albumPath, file);
        const outName = path.parse(file).name + '.jpg';

        const fullRel = path.join('optimized', 'full', category, albumDir.name, outName);
        const fullAbs = path.join(OPTIMIZED_DIR, 'full', category, albumDir.name, outName);
        const thumbRel = path.join('optimized', 'thumb', category, albumDir.name, outName);
        const thumbAbs = path.join(OPTIMIZED_DIR, 'thumb', category, albumDir.name, outName);

        try {
          await makeVersion(srcPath, fullAbs, FULL_WIDTH, FULL_QUALITY);
          await makeVersion(srcPath, thumbAbs, THUMB_WIDTH, THUMB_QUALITY);
          const miniRel = path.join('optimized', 'mini', category, albumDir.name, outName);
          await makeVersion(srcPath, path.join(__dirname, miniRel), MINI_WIDTH, MINI_QUALITY);
          photos.push(toWebPath(fullRel));
          thumbs.push(toWebPath(thumbRel));
          minis.push(toWebPath(miniRel));
        } catch (err) {
          console.error(`Erreur compression ${srcPath}:`, err.message);
        }
      }

      if (videos.length > 0) {
        albums.push({
          category,
          title: albumTitle,
          cover: videos[0].posterThumb || thumbs[0] || '',
          videos,
          photos,
          thumbs,
          minis
        });
      } else if (photos.length > 0) {
        albums.push({
          category,
          title: albumTitle,
          cover: thumbs[0],
          photos,
          thumbs,
          minis
        });
      }
    }
  }

  const output = `window.GALLERY = ${JSON.stringify(albums, null, 2)};\n`;
  fs.writeFileSync(OUTPUT_FILE, output);
  console.log(`Galerie generee : ${albums.length} album(s), miniatures + qualite complete generees.`);
  albums.forEach(a => console.log(`  - [${a.category}] ${a.title} (${a.photos.length} photos${a.videos ? `, ${a.videos.length} video(s)` : ''})`));
}

buildGallery().catch(err => {
  console.error('Erreur lors de la generation de la galerie:', err);
  process.exit(1);
});
