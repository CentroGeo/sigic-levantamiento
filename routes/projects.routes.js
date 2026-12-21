const express = require('express');
const router = express.Router();

const projectsController = require('../controllers/projects.controller');
const Authenticator = require("../helpers/Authenticator");
const Filer = require('../helpers/Filer');
const { validarToken } = require('../middleware/auth');

const auth = new Authenticator();
const filer = new Filer("proyectos", "imagen");

//Apis para las vista de usuario 
router.get('/public', projectsController.publicProjects);
const { proyectoEnVisor, fichaPublica, entregarAdjunto } = require('../controllers/adjuntos.controller');
router.get('/public/:id', proyectoEnVisor);
router.get('/public/:id/contributions/:contributionId', fichaPublica);
router.get('/public/:id/contributions/:contributionId/media/:index', entregarAdjunto(true));
router.post('/own', validarToken, projectsController.ownprojects);
router.post('/shared', validarToken, projectsController.sharedProjects);

//Apis para creación, edición y desactivación de proyectos
router.post('/create', validarToken, filer.sigleUpload("image"), projectsController.createProject);
router.put('/update/:id', validarToken, filer.sigleUpload("image"), projectsController.updateProject);
router.put('/deactivate/:id', validarToken, projectsController.deactivateProject);
router.post('/register/:id', validarToken, projectsController.getRegisterProject);

//Apis para compartir proyectos con otros usuarios
router.post('/shared/:project/user/list', validarToken, projectsController.sharedProjectsUserList);
router.post('/shared/:project/user/add', validarToken, projectsController.sharedProjectsUserAdd);
router.delete('/shared/:project/user/:user_id/remove', validarToken, projectsController.sharedProjectsUserRemove);
router.post('/shared/:project/user/:user_id/update', validarToken, projectsController.sharedProjectsUserUpdate);

//Apis para las vistas de revisores
router.post('/reviewer/list', validarToken, projectsController.reviewerProjects);

//Api para cambiar status de los proyectos
router.post('/reviewer/status/:id', validarToken, projectsController.reviewerProjectsStatus);

//Api para eliminar sin no se utiliza
router.post('/raising/:project/list', projectsController.raisingProjectsUserList);

module.exports = router;
