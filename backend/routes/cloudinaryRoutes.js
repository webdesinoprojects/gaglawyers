const express = require('express');
const { uploadToCloudinary, deleteFromCloudinary } = require('../controllers/cloudinaryUploadController');
const { uploadSingleImage } = require('../utils/cloudinaryUpload');
const { protect, adminOnly } = require('../middleware/auth');

const router = express.Router();

router.post('/upload', protect, adminOnly, uploadSingleImage('image'), uploadToCloudinary);
router.delete('/delete', protect, adminOnly, deleteFromCloudinary);

module.exports = router;
