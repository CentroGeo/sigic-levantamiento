const express = require('express');
const router = express.Router();
const { validarToken } = require('../middleware/auth');

const downloadsController = require('../controllers/downloads.controller');

//Apis para las creación, edicion y eliminación de descargas
router.post('/user/list', validarToken, downloadsController.listUserDownload);
router.delete('/user/:id', downloadsController.removeUserDownload);
router.post('/user/download', downloadsController.userDownloadRegisters);

router.post('/owner/downloads', downloadsController.listOwnerDownloads);

router.post('/reviewer/list', validarToken, downloadsController.listReviewer);
router.post('/reviewer/status/:id', validarToken, downloadsController.updateStatusReviewer);


module.exports = router