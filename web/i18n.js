// Page text in Arabic, French and English. The language choice is kept in this
// browser only (localStorage); nothing leaves the device.
export const LANGS = ['ar', 'fr', 'en'];
const KEY = 'pca-lang';

export const T = {
  en: {
    langName: 'English', langLabel: 'Language',
    docTitle: 'Photo Cull AI — sort a shoot in your browser',
    lede: 'Find the sharpest, best-exposed frame in each burst and mark the rest. Your photos stay on this device.',
    choosePhotos: 'Choose photos', chooseFolder: 'Choose a folder',
    genre: 'Genre preset', genres: { events: 'Events', portrait: 'Portrait', street: 'Street', landscape: 'Landscape' },
    gap: 'Burst gap (seconds)',
    exportXmp: 'Download Lightroom XMP (.zip)', exportCsv: 'Download report (.csv)', clear: 'Clear',
    note1: 'Scores: sharpness (multi-scale Laplacian), exposure (clipping and balance). Similar frames taken within the burst gap are grouped, and the best one is picked. Eyes-open scoring needs a face model and is not in the browser version yet.',
    note2: 'RAW files are read from their built-in JPEG preview. Lightroom reads .xmp sidecars for RAW files; for JPEGs, use the CSV report.',
    drop: 'Drop photos here', show: 'Show',
    filters: { all: 'All', pick: 'Picks', hold: 'Maybe', reject: 'Rejects' },
    noPhotos: 'No photos found in that selection. JPEG, PNG, WebP and most RAW files work.',
    reading: (i, n, name) => `Reading ${i} of ${n}: ${name}`,
    skipped: (n, list) => `Skipped ${n} file(s) this browser can't open: ${list}`,
    summary: (n, g, p, h, r) => `${n} photos in ${g} groups · ${p} picks · ${h} maybe · ${r} rejects`,
    empty: 'Add photos to start.',
    group: (n) => `Group ${n}`, groupSimilar: (n, k) => `Group ${n} · ${k} similar frames`,
    sharp: 'Sharp', exposure: 'Exposure', score: 'Score', decision: 'Decision',
    actions: { pick: 'Pick', hold: 'Maybe', reject: 'Reject' },
    rawPreview: 'RAW preview', groupedBy: (s) => `Grouped by ${s}`,
    timeSource: { camera: 'camera time', file: 'file date' },
  },
  fr: {
    langName: 'Français', langLabel: 'Langue',
    docTitle: 'Photo Cull AI — trier une séance photo dans le navigateur',
    lede: 'Trouvez l’image la plus nette et la mieux exposée de chaque rafale, et marquez les autres. Vos photos restent sur cet appareil.',
    choosePhotos: 'Choisir des photos', chooseFolder: 'Choisir un dossier',
    genre: 'Type de séance', genres: { events: 'Événement', portrait: 'Portrait', street: 'Rue', landscape: 'Paysage' },
    gap: 'Écart entre rafales (secondes)',
    exportXmp: 'Télécharger les XMP Lightroom (.zip)', exportCsv: 'Télécharger le rapport (.csv)', clear: 'Tout effacer',
    note1: 'Notes : netteté (laplacien multi-échelle), exposition (écrêtage et équilibre). Les images proches prises dans l’écart de rafale sont regroupées, et la meilleure est retenue. La détection des yeux ouverts nécessite un modèle de visage et n’est pas encore dans la version navigateur.',
    note2: 'Les fichiers RAW sont lus à partir de leur aperçu JPEG intégré. Lightroom lit les fichiers .xmp pour les RAW ; pour les JPEG, utilisez le rapport CSV.',
    drop: 'Déposez des photos ici', show: 'Afficher',
    filters: { all: 'Toutes', pick: 'Retenues', hold: 'Peut-être', reject: 'Rejetées' },
    noPhotos: 'Aucune photo dans cette sélection. Les JPEG, PNG, WebP et la plupart des RAW fonctionnent.',
    reading: (i, n, name) => `Lecture ${i} sur ${n} : ${name}`,
    skipped: (n, list) => `${n} fichier(s) ignoré(s), ce navigateur ne peut pas les ouvrir : ${list}`,
    summary: (n, g, p, h, r) => `${n} photos en ${g} groupes · ${p} retenues · ${h} peut-être · ${r} rejetées`,
    empty: 'Ajoutez des photos pour commencer.',
    group: (n) => `Groupe ${n}`, groupSimilar: (n, k) => `Groupe ${n} · ${k} images proches`,
    sharp: 'Netteté', exposure: 'Exposition', score: 'Note', decision: 'Décision',
    actions: { pick: 'Retenir', hold: 'Peut-être', reject: 'Rejeter' },
    rawPreview: 'aperçu RAW', groupedBy: (s) => `Regroupé selon ${s}`,
    timeSource: { camera: 'l’heure de l’appareil', file: 'la date du fichier' },
  },
  ar: {
    langName: 'العربية', langLabel: 'اللغة',
    docTitle: 'Photo Cull AI — فرز جلسة تصوير في المتصفح',
    lede: 'اعثر على أوضح صورة وأفضلها إضاءةً في كل سلسلة لقطات، وصنّف الباقي. تبقى صورك على هذا الجهاز.',
    choosePhotos: 'اختيار صور', chooseFolder: 'اختيار مجلد',
    genre: 'نوع الجلسة', genres: { events: 'مناسبات', portrait: 'بورتريه', street: 'شارع', landscape: 'مناظر طبيعية' },
    gap: 'الفاصل بين اللقطات المتتالية (ثوانٍ)',
    exportXmp: 'تنزيل ملفات XMP للايتروم (.zip)', exportCsv: 'تنزيل التقرير (.csv)', clear: 'مسح الكل',
    note1: 'التقييم: الوضوح (لابلاسيان متعدد المقاييس)، والإضاءة (الاحتراق والتوازن). تُجمع اللقطات المتشابهة الملتقطة ضمن الفاصل الزمني، ويُختار أفضلها. يتطلب تقييم العينين المفتوحتين نموذجًا للوجه، وهو غير متوفر في نسخة المتصفح بعد.',
    note2: 'تُقرأ ملفات RAW من معاينة JPEG المضمّنة فيها. يقرأ لايتروم ملفات ‎.xmp‎ المرافقة لملفات RAW؛ أما لصور JPEG فاستخدم تقرير CSV.',
    drop: 'أفلت الصور هنا', show: 'عرض',
    filters: { all: 'الكل', pick: 'المختارة', hold: 'ربما', reject: 'المرفوضة' },
    noPhotos: 'لا توجد صور في هذا الاختيار. تعمل صور JPEG وPNG وWebP ومعظم ملفات RAW.',
    reading: (i, n, name) => `قراءة ${i} من ${n}: ${name}`,
    skipped: (n, list) => `ملفات لا يستطيع هذا المتصفح فتحها (${n}): ${list}`,
    summary: (n, g, p, h, r) => `الصور: ${n} · المجموعات: ${g} · المختارة: ${p} · ربما: ${h} · المرفوضة: ${r}`,
    empty: 'أضف صورًا للبدء.',
    group: (n) => `المجموعة ${n}`, groupSimilar: (n, k) => `المجموعة ${n} · لقطات متشابهة: ${k}`,
    sharp: 'الوضوح', exposure: 'الإضاءة', score: 'النتيجة', decision: 'القرار',
    actions: { pick: 'اختيار', hold: 'ربما', reject: 'رفض' },
    rawPreview: 'معاينة RAW', groupedBy: (s) => `جُمعت حسب ${s}`,
    timeSource: { camera: 'وقت الكاميرا', file: 'تاريخ الملف' },
  },
};

export function initialLang() {
  try {
    const saved = localStorage.getItem(KEY);
    if (LANGS.includes(saved)) return saved;
  } catch { /* storage blocked */ }
  const nav = ((typeof navigator !== 'undefined' && navigator.language) || 'en').slice(0, 2).toLowerCase();
  return LANGS.includes(nav) ? nav : 'en';
}

export function saveLang(lang) {
  try { localStorage.setItem(KEY, lang); } catch { /* not saved; the page still works */ }
}
