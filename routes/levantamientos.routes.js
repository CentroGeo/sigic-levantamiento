const express = require('express');
const router = express.Router();
const { validarToken } = require('../middleware/auth');

const levantamientosController = require('../controllers/levantamientos.controller');
const Authenticator = require("../helpers/Authenticator");
const Filer = require('../helpers/Filer');

const auth = new Authenticator();
const filer = new Filer("levantamientos");

//Apis para las creación, edicion y eliminación de levantamientos
router.post("/user/list", validarToken, levantamientosController.listUser);

//router.post("/user/create", levantamientosController.create);
router.post("/user/create", validarToken, filer.arrayUpload("media", 10), levantamientosController.createLevantamiento);
router.delete("/user/register/:id", validarToken, levantamientosController.deleteLevantamiento);

router.post('/user/register/v2', validarToken, levantamientosController.getRegisterV2);
const { entregarAdjunto } = require('../controllers/adjuntos.controller');
router.get('/user/register/:id/media/:index', validarToken, entregarAdjunto(false));
//router.post('/user/register', levantamientosController.getRegister);
//router.post("/user/update", auth.verifyToken, levantamientosController.update);


//Api para revisor de levantamientos
router.post("/reviewer/list", validarToken, levantamientosController.listReviewer);
router.post('/reviewer/status/:id', validarToken, levantamientosController.reviewerLevantamientosStatus);

//Api para chat de un levantamiento
router.post("/chat/list", levantamientosController.listChat);
router.put("/chat/reviewer/:id", levantamientosController.chatReviewer);
router.put("/chat/creator/:id", levantamientosController.chatCreator);



module.exports = router;
