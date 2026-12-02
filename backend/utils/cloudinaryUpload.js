const path = require('path');
const multer = require('multer');
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const cloudinary = require('../config/cloudinary');

const MAX_FILE_SIZE_MB = 5;
const ALLOWED_FORMATS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'heic', 'heif'];
const ALLOWED_MIME_TYPES = [
  'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif', 'image/heic', 'image/heif',
];
const ALLOWED_FORMATS_LABEL = 'JPG, PNG, GIF, WebP, AVIF or HEIC';

// HEIC/HEIF only display in Safari, so they are converted to JPG on upload and
// the saved URL works in every browser. Everything else is stored as uploaded.
const HEIF_FORMATS = ['heic', 'heif'];
// Windows browsers often send HEIC files with an empty or generic MIME type,
// so for these the extension decides.
const GENERIC_MIME_TYPES = ['', 'application/octet-stream'];

const fileExtension = (file) => path.extname(file.originalname || '').slice(1).toLowerCase();

const isHeif = (file) =>
  HEIF_FORMATS.includes(fileExtension(file)) ||
  ['image/heic', 'image/heif'].includes(String(file.mimetype).toLowerCase());

const storage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: async (req, file) => ({
    folder: 'gaglawyers',
    allowed_formats: ALLOWED_FORMATS,
    ...(isHeif(file) ? { format: 'jpg' } : {}),
    transformation: [
      { width: 1200, height: 1200, crop: 'limit' },
      { quality: 'auto:good' },
      { fetch_format: 'auto' }
    ],
  }),
});

// Reject unsupported formats before the file is streamed to Cloudinary, so the
// admin gets a clear message instead of a generic server error.
const fileFilter = (req, file, cb) => {
  const ext = fileExtension(file);
  const mime = String(file.mimetype || '').toLowerCase();
  const extOk = !ext || ALLOWED_FORMATS.includes(ext);
  const mimeOk = ALLOWED_MIME_TYPES.includes(mime) ||
    (GENERIC_MIME_TYPES.includes(mime) && HEIF_FORMATS.includes(ext));

  if (mimeOk && extOk) {
    return cb(null, true);
  }

  // Name the part that failed: a renamed .avif → .jpg still reports AVIF.
  const shown = !mimeOk
    ? String(file.mimetype || 'unknown').replace(/^image\//, '')
    : ext;
  const error = new Error(
    `Unsupported image format (${shown.toUpperCase()}). Please upload a ${ALLOWED_FORMATS_LABEL} image.`
  );
  error.code = 'INVALID_FILE_TYPE';
  return cb(error);
};

const cloudinaryUpload = multer({
  storage: storage,
  fileFilter: fileFilter,
  limits: {
    fileSize: MAX_FILE_SIZE_MB * 1024 * 1024,
  },
});

// Turns multer / Cloudinary failures into a JSON response the admin UI can show.
// Client mistakes (format, size, field name) are 400s. Cloudinary account or
// configuration problems are 502s: never forward Cloudinary's own 401, because
// the admin UI treats a 401 as an expired login.
const toUploadErrorResponse = (err) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return { status: 400, message: `Image is too large. Maximum size is ${MAX_FILE_SIZE_MB} MB.` };
    }
    if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      return { status: 400, message: `Unexpected file field "${err.field}". Send the image in the "image" field.` };
    }
    return { status: 400, message: `Upload failed: ${err.message}` };
  }

  if (err.code === 'INVALID_FILE_TYPE') {
    return { status: 400, message: err.message };
  }

  const cloudinaryStatus = Number(err.http_code);
  if (cloudinaryStatus === 400) {
    // e.g. "Image file format avif not allowed", corrupt or unreadable file
    return { status: 400, message: `Image rejected: ${err.message}` };
  }
  if (cloudinaryStatus === 401 || cloudinaryStatus === 403) {
    return { status: 502, message: 'Image storage is not configured correctly. Please contact the site administrator.' };
  }

  return { status: 502, message: 'Image upload service is unavailable. Please try again later.' };
};

const uploadSingleImage = (fieldName = 'image') => {
  const handler = cloudinaryUpload.single(fieldName);

  return (req, res, next) => {
    handler(req, res, (err) => {
      if (!err) return next();

      console.error('[cloudinaryUpload] upload failed:', err);
      const { status, message } = toUploadErrorResponse(err);
      return res.status(status).json({ success: false, message });
    });
  };
};

module.exports = cloudinaryUpload;
module.exports.uploadSingleImage = uploadSingleImage;
module.exports.ALLOWED_FORMATS = ALLOWED_FORMATS;
module.exports.MAX_FILE_SIZE_MB = MAX_FILE_SIZE_MB;
