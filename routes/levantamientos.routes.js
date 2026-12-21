const express = require('express');
const router = express.Router();
const { operacion } = require('../helpers/registroOperativo');
const { validarToken } = require('../middleware/auth');

const levantamientosController = require('../controllers/levantamientos.controller');
const Authenticator = require("../helpers/Authenticator");
const Filer = require('../helpers/Filer');

const auth = new Authenticator();
const filer = new Filer("levantamientos");

//Apis para las creación, edicion y eliminación de levantamientos
router.post("/user/list", operacion('listar_aportes'), validarToken, levantamientosController.listUser);

//router.post("/user/create", levantamientosController.create);
router.post("/user/create", operacion('guardar_aporte'), validarToken, filer.arrayUpload("media", 10), levantamientosController.createLevantamiento);
router.delete("/user/register/:id", validarToken, levantamientosController.deleteLevantamiento);
router.put("/user/update/:id", operacion('guardar_aporte'), validarToken, filer.arrayUpload("media", 10), levantamientosController.updateLevantamiento);
router.get("/:id/export", operacion('exportar_aporte'), validarToken, levantamientosController.exportContribution);

router.post('/user/register/v2', operacion('consultar_aporte'), validarToken, levantamientosController.getRegisterV2);
const { entregarAdjunto } = require('../controllers/adjuntos.controller');
router.get('/user/register/:id/media/:index', validarToken, entregarAdjunto(false));
//router.post('/user/register', levantamientosController.getRegister);
//router.post("/user/update", auth.verifyToken, levantamientosController.update);


//Api para revisor de levantamientos
router.post("/reviewer/list", operacion('listar_revision_aportes'), validarToken, levantamientosController.listReviewer);
router.post('/reviewer/status/:id', operacion('revisar_aporte'), validarToken, filer.arrayUpload("media", 10), levantamientosController.reviewerLevantamientosStatus);

//Api para chat de un levantamiento
router.post("/chat/list", operacion('consultar_mensajes'), levantamientosController.listChat);
router.put("/chat/reviewer/:id", operacion('responder_revision_aporte'), levantamientosController.chatReviewer);
router.put("/chat/creator/:id", operacion('responder_aporte'), levantamientosController.chatCreator);



module.exports = router;
