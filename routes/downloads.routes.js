const express = require('express');
const router = express.Router();
const { operacion } = require('../helpers/registroOperativo');
const { validarToken } = require('../middleware/auth');

const downloadsController = require('../controllers/downloads.controller');

//Apis para las creación, edicion y eliminación de descargas
router.post('/user/list', operacion('listar_descargas'), validarToken, downloadsController.listUserDownload);
router.get('/user/:id/file', operacion('descargar_exportacion'), validarToken, downloadsController.downloadApprovedFile);
router.delete('/user/:id', validarToken, downloadsController.removeUserDownload);
router.post('/user/download', operacion('preparar_exportacion'), validarToken, downloadsController.userDownloadRegisters);

router.post('/owner/downloads', operacion('preparar_exportacion_proyecto'), validarToken, downloadsController.listOwnerDownloads);

router.post('/reviewer/list', operacion('listar_revision_descargas'), validarToken, downloadsController.listReviewer);
router.post('/reviewer/status/:id', operacion('revisar_descarga'), validarToken, downloadsController.updateStatusReviewer);


module.exports = router
