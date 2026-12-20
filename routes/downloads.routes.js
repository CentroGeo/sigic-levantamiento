const express = require('express');
const router = express.Router();
const { validarToken } = require('../middleware/auth');

const downloadsController = require('../controllers/downloads.controller');

//Apis para las creación, edicion y eliminación de descargas
router.post('/user/list', validarToken, downloadsController.listUserDownload);
router.get('/user/:id/file', validarToken, downloadsController.downloadApprovedFile);
router.delete('/user/:id', validarToken, downloadsController.removeUserDownload);
router.post('/user/download', validarToken, downloadsController.userDownloadRegisters);

router.post('/owner/downloads', validarToken, downloadsController.listOwnerDownloads);

router.post('/reviewer/list', validarToken, downloadsController.listReviewer);
router.post('/reviewer/status/:id', validarToken, downloadsController.updateStatusReviewer);


module.exports = router