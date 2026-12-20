const { paginaValida, estadoValido, idValido, correoValido } = require('../helpers/filtrosLevantamiento');
const { databasePool } = require("../postgres.db");
const wellknown = require("wellknown");

//import { stringify } from "wellknown/wellknown.js";
const fs = require("fs");
const path = require("path");

const exif = require("exiftool");
const appRoot = require("app-root-path");
const im = require("imagemagick");
const Mailer = require("../helpers/Mailer");

const projectsController = {};

const puedeAdministrarProyecto = `(
  p.id_propietario = $1 OR EXISTS (
    SELECT 1 FROM public.proyectos_usuarios acceso
    WHERE acceso.proyecto_id = p.id AND acceso.correo = $1 AND acceso.rol = 'administrar'
  )
)`;
const rolesParticipante = new Set(['administrar', 'revisar', 'aporta', 'ver']);


/*********** Sección API de Proyectos *****************/

/**
 * @swagger
 * /projects/public:
 *   get:
 *     tags: [Proyectos]
 *     summary: "Obtener proyectos p&uacute;blicos"
 *     description: "Obtener la lista de proyectos p&uacute;blicos"
 *     parameters:
 *       - in: query
 *         name: page
 *         required: false
 *         description: "P&aacute;gina"
 *       - in: query
 *         name: limit
 *         required: false
 *         description: "N&uacute;mero de proyectos por p&aacute;gina"
 *     responses:
 *       200:
 *         description: "Lista de proyectos p&uacute;blicos"
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     page:
 *                       type: number
 *                     limit:
 *                       type: number
 *                     total:
 *                       type: number
 *                     totalPages:
 *                       type: number
 *                 proyectos:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: number
 *                       titulo:
 *                         type: string
 *                       descripcion:
 *                         type: string
 *                       imagen:
 *                         type: string
 *                       ruta:
 *                         type: string
 *                       num_aportaciones:
 *                         type: number
 *                       es_institucion:
 *                         type: boolean
 *                       es_privada:
 *                         type: boolean
 *                       fecha_creacion:
 *                         type: string
 *                       fecha_actualizacion:
 *                         type: string
 */
projectsController.publicProjects = async (req, res) => {
  try {
    const page = paginaValida(req.query.page);
    if (page === null) return res.status(400).send({ message: 'La página debe ser un entero positivo válido.' });
    const limit = 12;
    const offset = (page - 1) * limit;

    const query = `
      SELECT l.*,
        l.region as ruta,
        CONCAT('apidev/', REPLACE(l.imagen,'./','')) as path_media_folder,
        l.es_institucion,
        count(l2.id) as num_aportaciones
      FROM public.proyectos as l
      LEFT JOIN public.levantamientos l2 on l2.id_proyecto = l.id
      WHERE l.es_privada = false and l.activo=true
      GROUP BY l.id
      ORDER BY l.id DESC
      LIMIT  $1
      OFFSET $2
    `;

    const countQuery = `
      SELECT COUNT(*) AS total
      FROM public.proyectos
      WHERE es_privada = false AND activo = true
    `;

    const [{ rows: proyectos }, { rows: countRows }] = await Promise.all([
      databasePool.query({ text: query, values: [limit, offset] }),
      databasePool.query(countQuery)
    ]);

    const total = Number(countRows[0].total);
    const totalPages = Math.ceil(total / limit)

    return res.status(200).send({
      pagination: {
        page,
        limit,
        total,
        totalPages
      },
      proyectos: proyectos
    });

  } catch (error) {
    return res.status(400).send({ message: error.message });
  }

};

/**
 * @swagger
 * /projects/own:
 *   post:
 *     tags: [Proyectos]
 *     summary: "Obtener proyectos propios de un usuario"
 *     description: "Obtener la lista de proyectos propios de un usuario"
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               email:
 *                 type: string
 *                 description: "Correo electr&oacute;nico del usuario"
 *                 example: "usuario@example.com"
 * 
 *     responses:
 *       "200":
 *         description: "OK"
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     page:
 *                       type: integer
 *                       description: "P&aacute actual"
 *                     limit:
 *                       type: integer
 *                       description: "L&iacute m&aacute de proyectos por p&aacute"
 *                     total:
 *                       type: integer
 *                       description: "Total de proyectos"
 *                     totalPages:
 *                       type: integer
 *                       description: "Total de p&aacuteinas"
 *                 proyectos:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: integer
 *                         description: "ID del proyecto"
 *                       nombre:
 *                         type: string
 *                         description: "Nombre del proyecto"
 *                       region:
 *                         type: string
 *                         description: "Ruta del proyecto"
 *                       path_media_folder:
 *                         type: string
 *                         description: "Ruta de la carpeta de medios del proyecto"
 *                       es_institucion:
 *                         type: boolean
 *                         description: "Indica si el proyecto es de una instituci&oacute;n"
 *                       num_aportaciones:
 *                         type: integer
 *                         description: "Total de aportaciones del proyecto"
 *       "400":
 *         description: "Bad Request"
 *       "500":
 *         description: "Internal Server Error"
 */
projectsController.ownprojects = async (req, res) => {
  try {
    const userEmail = req.user.email;


    const page = paginaValida(req.body.page);
    if (page === null) return res.status(400).send({ message: 'La página debe ser un entero positivo válido.' });
    const limit = 12;
    const offset = (page - 1) * limit;

    const query = `
      SELECT l.*,
            l.region AS ruta,
            CONCAT('apidev/', REPLACE(l.imagen,'./','')) AS path_media_folder,
            l.es_institucion,
            count(l2.id) as num_aportaciones
      FROM public.proyectos AS l
      LEFT JOIN public.levantamientos l2 on l2.id_proyecto = l.id
      WHERE 
        l.id_propietario = $1 and l.activo=true
      GROUP BY l.id
      ORDER BY l.id DESC
      LIMIT $2
      OFFSET $3
    `;

    const countQuery = `
      SELECT COUNT(*) AS total
      FROM public.proyectos AS l
      WHERE l.id_propietario = $1 AND l.activo = true
    `;

    const [{ rows: proyectos }, { rows: countRows }] = await Promise.all([
      databasePool.query({ text: query, values: [userEmail, limit, offset] }),
      databasePool.query({ text: countQuery, values: [userEmail] })
    ]);

    const total = Number(countRows[0].total);
    const totalPages = Math.ceil(total / limit)

    return res.status(200).send({
      pagination: {
        page,
        limit,
        total,
        totalPages
      },
      proyectos: proyectos
    });
  } catch (error) {
    return res.status(400).send({ message: error.message });
  }
}

/**
 * @swagger
 * /projects/shared:
 *   post:
 *     tags: [Proyectos]
 *     summary: "Obtener proyectos compartidos con un usuario"
 *     description: "Obtener la lista de proyectos compartidos con un usuario"
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               email:
 *                 type: string
 *                 description: "Correo electr&oacute;nico del usuario"
 *                 example: "usuario@example.com"
 *               page:
 *                 type: integer
 *                 description: "P&aacute actual" 
 *                 example: 1
 *                 required: false
 *     responses:
 *       "200":
 *         description: "OK"
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     page:
 *                       type: integer
 *                       description: "P&aacute actual"
 *                     limit:
 *                       type: integer
 *                       description: "L&iacute m&aacute de proyectos por p&aacute"
 *                     total:
 *                       type: integer
 *                       description: "Total de proyectos"
 *                     totalPages:
 *                       type: integer
 *                       description: "Total de p&aacuteinas"
 *                 proyectos:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: integer
 *                         description: "ID del proyecto"
 *                       nombre:
 *                         type: string
 *                         description: "Nombre del proyecto"
 *                       region:
 *                         type: string
 *                         description: "Ruta del proyecto"
 *                       path_media_folder:
 *                         type: string
 *                         description: "Ruta de la carpeta de medios del proyecto"
 *                       es_institucion:
 *                         type: boolean
 *                         description: "Indica si el proyecto es de una instituci&oacute;n"
 *                       num_aportaciones:
 *                         type: integer
 *                         description: "Total de aportaciones del proyecto"
 *       "400":
 *         description: "Bad Request"
 *       "500":
 *         description: "Internal Server Error"
 */

projectsController.sharedProjects = async (req, res) => {
  try {
    const userEmail = req.user.email;


    const page = paginaValida(req.body.page);
    if (page === null) return res.status(400).send({ message: 'La página debe ser un entero positivo válido.' });
    const limit = 12;
    const offset = (page - 1) * limit;

    const query = `
      SELECT l.*,
            l.region AS ruta,
            pu.rol as rol,
            CONCAT('apidev/', REPLACE(l.imagen,'./','')) AS path_media_folder,
            l.es_institucion,
            count(l2.id) as num_aportaciones
      FROM public.proyectos AS l
      INNER JOIN proyectos_usuarios pu ON l.id = pu.proyecto_id
      LEFT JOIN public.levantamientos l2 on l2.id_proyecto = l.id
      WHERE 
        pu.correo = $1
        AND pu.rol IN ('administrar', 'revisar', 'aporta', 'ver')
        AND l.activo = true
        AND l.activo=true
      GROUP BY l.id, pu.rol
      ORDER BY l.id DESC
      LIMIT $2
      OFFSET $3
    `;

    const countQuery = `
      SELECT COUNT(*) AS total
      FROM public.proyectos AS l
      INNER JOIN proyectos_usuarios pu ON l.id = pu.proyecto_id
      WHERE 
        pu.correo = $1
        AND pu.rol IN ('administrar', 'revisar', 'aporta', 'ver')
        AND l.activo = true
    `;

    const [{ rows: proyectos }, { rows: countRows }] = await Promise.all([
      databasePool.query({ text: query, values: [userEmail, limit, offset] }),
      databasePool.query({ text: countQuery, values: [userEmail] })
    ]);

    const total = Number(countRows[0].total);
    const totalPages = Math.ceil(total / limit)

    return res.status(200).send({
      pagination: {
        page,
        limit,
        total,
        totalPages
      },
      proyectos: proyectos
    });
  } catch (error) {
    return res.status(400).send({ message: error.message });
  }
}

/**
 * @swagger
 * /projects/register/:id:
 *   post:
 *     tags: [Proyectos]
 *     summary: Obtiene un proyecto por su id y usuario
 *     description: Obtiene un proyecto por su id y usuario
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *         description: ID del proyecto
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               email:
 *                 type: string
 *                 description: Correo electr&oacute;nico del usuario
 *               id:
 *                 type: integer
 *                 description: ID del proyecto
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 proyectos:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: integer
 *                         description: ID del proyecto
 *                       nombre:
 *                         type: string
 *                         description: Nombre del proyecto
 *                       region:
 *                         type: string
 *                         description: Ruta del proyecto
 *                       path_media_folder:
 *                         type: string
 *                         description: Ruta de la carpeta de medios del proyecto
 *                       es_institucion:
 *                         type: boolean
 *                         description: Indica si el proyecto es de una instituci&oacute;n
 *       400:
 *         description: Bad Request
 */
projectsController.getRegisterProject = async (req, res) => {
  try {
    const userEmail = req.user.email;
    const id = req.params.id;

    const query = `
      SELECT l.*,
        l.region as ruta,
        CONCAT('apidev/', REPLACE(l.imagen,'./','')) as path_media_folder,
        l.es_institucion,
        count(l2.id) as num_aportaciones
      FROM public.proyectos as l
      LEFT JOIN public.levantamientos l2 on l2.id_proyecto = l.id
      WHERE l.id = $2 AND (
        l.id_propietario = $1 OR EXISTS (
          SELECT 1 FROM public.proyectos_usuarios acceso
          WHERE acceso.proyecto_id = l.id AND acceso.correo = $1 AND acceso.rol = 'administrar'
        ) OR ($3::boolean AND l.status IN ('EN REVISION', 'APROBADO', 'RECHAZADO'))
      )
      GROUP BY l.id
      ORDER BY l.id DESC
    `;

    const { rows } = await databasePool.query({ text: query, values: [userEmail, id, req.user.puedeRevisarProyectos === true] });

    return res.status(200).send({
      proyectos: rows
    });

  } catch (error) {
    return res.status(400).send({ message: error.message });
  }
}

/**
 * Crea un nuevo proyecto
 * @swagger
 * /projects/create:
 *   post:
 *     tags: [Proyectos]
 *     summary: Crear un nuevo proyecto
 *     description: Crear un nuevo proyecto con soporte para subida de imagen
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               nombre:
 *                 type: string
 *                 description: Nombre del proyecto
 *               categoria:
 *                 type: string
 *                 description: Categor&iacute;a del proyecto
 *               institucion:
 *                 type: string
 *                 description: Instituci&oacute;n del proyecto
 *               file:
 *                 type: string
 *                 format: binary
 *                 description: Imagen principal del proyecto
 *               id_propietario:
 *                 type: string
 *                 description: ID (email) del propietario del proyecto
 *               ficha_proyecto:
 *                 type: string
 *                 description: JSON string con la estructura de la ficha/cuestionario
 *               lider:
 *                 type: string
 *                 description: Lider del proyecto
 *               objetivo:
 *                 type: string
 *                 description: Objetivo del proyecto
 *               instrucciones:
 *                 type: string
 *                 description: Instrucciones del proyecto
 *               producto:
 *                 type: string
 *                 description: Producto esperado del proyecto
 *               esInstitucion:
 *                 type: string
 *                 enum: ["0", "1"]
 *                 description: Indica si el proyecto es de una instituci&oacute;n
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   description: Estado de la operaci&oacute;n
 *                 proyecto:
 *                   type: object
 *                   description: Proyecto creado
 */
projectsController.createProject = async (req, res) => {

  if (!req.body.nombre)
    return res.status(400).send({ message: "Falta el nombre del proyecto" });

  const url_first_image = req.file ? req.file.path : null;
  let esInstitucion = req.body.esInstitucion == "1" ? true : false;

  try {
    const fields = {
      nombre: req.body.nombre,
      categoria: req.body.categoria,
      institucion: req.body.institucion,
      imagen: url_first_image,
      activo: true,
      id_propietario: req.user.email,
      fecha_creacion: new Date(),
      ficha_proyecto: req.body.ficha_proyecto,
      status: "SIN EVALUAR",
      lider: req.body.lider,
      objetivo: req.body.objetivo,
      instrucciones: req.body.instrucciones,
      producto: req.body.producto,
      es_institucion: esInstitucion,
      es_privada: true,
    };

    const filteredEntries = Object.entries(fields)
      .filter(([_, value]) => value !== null && value !== undefined);

    // Columnas
    const columns = filteredEntries.map(([key]) => key);

    // placeholders $1, $2, ...
    const placeholders = filteredEntries.map((_, i) => `$${i + 1}`);

    // Valores
    const values = filteredEntries.map(([_, value]) => value);

    const query = `
      INSERT INTO public.proyectos (
        ${columns.join(', ')}
      )
      VALUES (
        ${placeholders.join(', ')}
      )
      RETURNING *
    `;

    const { rows } = await databasePool.query({
      text: query,
      values,
    });

    return res.status(200).send({
      status: "Proyecto guardado",
      proyecto: rows[0]
    });
  } catch (error) {
    console.log(error);
    return res.status(400).send({ message: error.message });
  }
};

/**
 * Actualizar un proyecto en la base de datos
 * @swagger
 * /projects/update/:id:
 *   put:
 *     tags: [Proyectos]
 *     summary: Actualizar un proyecto
 *     description: Actualizar un proyecto en la base de datos
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: ID del proyecto
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               id:
 *                 type: integer
 *                 description: ID del proyecto
 *               nombre:
 *                 type: string
 *                 description: Nombre del proyecto
 *               categoria:
 *                 type: string
 *                 description: Categor&iacute del proyecto
 *               institucion:
 *                 type: string
 *                 description: Instituci&oacute;n del proyecto
 *               imagen:
 *                 type: string (optional)
 *                 description: Imagen del proyecto
 *               activo:
 *                 type: boolean
 *                 description: Activo del proyecto
 *               id_propietario:
 *                 type: string
 *                 description: ID del propietario del proyecto
 *               ficha_proyecto:
 *                 type: string
 *                 description: Ficha del proyecto
 *               status:
 *                 type: string
 *                 description: Estado del proyecto
 *               lider:
 *                 type: string
 *                 description: L&iacuteder del proyecto
 *               objetivo:
 *                 type: string
 *                 description: Objetivo del proyecto
 *               instrucciones:
 *                 type: string
 *                 description: Instrucciones del proyecto
 *               producto:
 *                 type: string
 *                 description: Producto del proyecto
 *               esInstitucion: 
 *                 type: boolean
 *                 description: Indica si el proyecto es de una instituci&oacute;n
 *               isPrivate:
 *                 type: boolean  
 *                 description: Indica si el proyecto es privado
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   description: Estado de la operaci&oacute;n
 *                 proyecto:
 *                   type: object
 *                   description: Proyecto actualizado
 */
projectsController.updateProject = async (req, res) => {
  console.log("update project");
  let esInstitucion = req.body.esInstitucion == "1" ? true : false;

  try {
    const privacy = req.body.isPrivate;
    if (privacy !== undefined && ![true, false, 'true', 'false'].includes(privacy)) {
      return res.status(400).json({ message: 'El valor de privacidad no es válido.' });
    }
    const makePrivate = privacy === true || privacy === 'true';
    const publish = privacy === false || privacy === 'false';
    const fields = {
      nombre: req.body.nombre,
      categoria: req.body.categoria, // cambiar descripcion por categoria
      institucion: req.body.institucion,
      ficha_proyecto: JSON.stringify(req.body.ficha_proyecto),
      lider: req.body.lider,
      objetivo: req.body.objetivo,
      instrucciones: req.body.instrucciones, // instrucciones
      producto: req.body.producto,
      es_institucion: esInstitucion,
      es_privada: privacy === undefined ? undefined : makePrivate,
      status: makePrivate ? 'SIN EVALUAR' : undefined,
    };

    const filteredEntries = Object.entries(fields)
      .filter(([_, value]) => value !== null && value !== undefined);

    if (filteredEntries.length === 0) {
      return res.status(400).json({
        message: 'No hay campos para actualizar',
      });
    }

    const setClause = filteredEntries
      .map(([key], index) => `${key === 'ficha_proyecto' ? `${key}=$${index + 2}::jsonb` : `${key}=$${index + 2}`}`)
      .join(', ');

    const values = [req.user.email, ...filteredEntries.map(([_, value]) => value)];
    values.push(req.params.id);


    const query = `
      UPDATE public.proyectos p
      SET ${setClause}
      WHERE p.id = $${values.length} AND ${puedeAdministrarProyecto}
        ${publish ? "AND p.status = 'APROBADO'" : ''}
      RETURNING *
    `;


    const { rows } = await databasePool.query({
      text: query,
      values,
    });

    if (!rows.length) {
      return res.status(404).send({ message: 'Proyecto no disponible para este cambio.' });
    }

    const url_first_image = req.file ? req.file.path : null;
    if (url_first_image) {
      const { rowCount } = await databasePool.query({
        text: `UPDATE public.proyectos p
                    SET imagen = $2
                    WHERE p.id = $3 AND ${puedeAdministrarProyecto}`,
        values: [req.user.email, url_first_image, req.params.id]
      });
      if (!rowCount) return res.status(404).send({ message: 'Proyecto no disponible para este cambio.' });
      if (rows[0].imagen) fs.unlink(rows[0].imagen, () => {});
    }

    return res.status(200).send({
      status: "Proyecto Actualizado",
      proyecto: rows[0]
    });
  } catch (error) {
    console.log("error al actualizar proyecto:", error);
    return res.status(400).send({ message: error.message });
  }
};

/**
 * Desactiva un proyecto
 * @swagger
 * /projects/deactivate/{id}:
 *   put:
 *     tags: [Proyectos]
 *     summary: Desactiva un proyecto
 *     description: Desactiva un proyecto
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: ID del proyecto
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               id:
 *                 type: integer
 *                 description: ID del proyecto
 *               activo:
 *                 type: boolean
 *                 description: Activo del proyecto
 *               id_desactivado_por:
 *                 type: integer
 *                 description: ID del usuario que desactiv&oacute; el proyecto
 *     responses:
 *       200:
 *         description: Proyecto actualizado
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   description: Estado de la operaci n
 *     400:
 *       description: Bad Request
 */
projectsController.deactivateProject = async (req, res) => {

  // id_desactivado_por: es el id de quien hizo el  ltimo cambio de estado (activado o desactivado) del proyecto
  // fecha_desactivacion: es la fecha del  ltimo cambio de estado (activado o desactivado) del proyecto

  try {
    const { rowCount } = await databasePool.query({
      text: `
        UPDATE public.proyectos
          SET 
            fecha_desactivacion=$1, 
            id_desactivado_por=$2, 
            activo=$3
        WHERE id=$4 AND id_propietario=$2
      `,
      values: [
        new Date(),
        req.user.email,
        false,
        req.params.id
      ]
    });

    if (!rowCount) {
      return res.status(404).send({ message: "Proyecto no disponible." });
    }

    return res.status(200).send({
      status: "Proyecto actualizado"
    });
  } catch (error) {
    return res.status(400).send({ message: error.message });
  }
};

/**
 * @swagger
 * /projects/shared/{project}/user/list:
 *   post:
 *     tags: [Proyectos]
 *     summary: "Obtener lista de usuarios que tienen acceso a un proyecto"
 *     description: "Obtener la lista de usuarios que tienen acceso a un proyecto"
 *     parameters:
 *       - in: path
 *         name: project
 *         required: true
 *         description: ID del proyecto
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               project:
 *                 type: integer
 *                 description: ID del proyecto
 *               user_id:
 *                 type: integer
 *                 description: ID del usuario
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 usuarios:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: integer
 *                         description: ID del usuario
 *                       correo:
 *                         type: string
 *                         description: Correo electr&oacute;nico del usuario
 *                       rol:
 *                         type: string
 *                         description: Rol del usuario en el proyecto (administrar, revisar, aporta, ver)
 *  
 */
projectsController.sharedProjectsUserList = async (req, res) => {
  try {
    const { rows } = await databasePool.query({
      text: `SELECT COALESCE(
          json_agg(pu ORDER BY pu.id) FILTER (WHERE pu.id IS NOT NULL), '[]'::json
        ) AS usuarios
        FROM public.proyectos p
        LEFT JOIN public.proyectos_usuarios pu ON pu.proyecto_id = p.id
        WHERE p.id = $2 AND ${puedeAdministrarProyecto}
        GROUP BY p.id`,
      values: [req.user.email, req.params.project],
    });
    if (!rows.length) return res.status(404).send({ message: 'Proyecto no disponible.' });
    return res.status(200).send({ usuarios: rows[0].usuarios });
  } catch (error) {
    return res.status(400).send({ message: error.message });
  }
};

/**
 * Agrega un usuario a un proyecto compartido
 * 
 * @swagger
 * /projects/shared/{project}/user/add:
 *   post:
 *     tags: [Proyectos]
 *     summary: Agrega un usuario a un proyecto compartido
 *     description: Agrega un usuario a un proyecto compartido
 *     parameters:
 *       - in: path
 *         name: project
 *         required: true
 *         description: ID del proyecto
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:   
 *           schema:
 *             type: object
 *             properties:
 *               project:
 *                 type: integer
 *                 description: ID del proyecto
 *               user_id:
 *                 type: integer
 *                 description: ID del usuario
 *               email:
 *                 type: string
 *                 description: Correo electr&oacute;nico del usuario
 *               rol:
 *                 type: string
 *                 description: Rol del usuario en el proyecto (administrar, revisar, aporta, ver)
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   description: Estado de la operaci n
 */
projectsController.sharedProjectsUserAdd = async (req, res) => {
  const { email, rol, message } = req.body || {};
  if (typeof email !== 'string' || !email.trim() || !rolesParticipante.has(rol)) {
    return res.status(400).send({ message: 'Indica un correo y un rol de participante válido.' });
  }
  const correo = email.trim();

  try {
    const { rows } = await databasePool.query({
      text: `INSERT INTO public.proyectos_usuarios
          (proyecto_id, correo, rol, created_date, es_notificado, texto)
        SELECT p.id, $3, $4, $5, true, $6 FROM public.proyectos p
        WHERE p.id = $2 AND ${puedeAdministrarProyecto}
        RETURNING *`,
      values: [req.user.email, req.params.project, correo, rol, new Date(), message],
    });
    if (!rows.length) return res.status(404).send({ message: 'Proyecto no disponible.' });

    try {
      const mailer = new Mailer();
      mailer.templateGuestUser();
      await mailer.send('Invitación a participar ', correo);
    } catch (error) {
      console.log(error);
    }
    return res.status(200).send({ status: 'Usuario guardado', usuarios: rows[0] });
  } catch (error) {
    return res.status(400).send({ message: error.message });
  }
};


/**
 * Elimina un usuario de un proyecto
 * @swagger
 * /projects/shared/{project}/user/{user_id}/remove:
 *   delete:
 *     tags: [Proyectos]
 *     summary: Elimina un usuario de un proyecto
 *     description: Elimina un usuario de un proyecto
 *     parameters:
 *       - in: path
 *         name: project
 *         required: true
 *         description: ID del proyecto
 *       - in: path
 *         name: user_id
 *         required: true
 *         description: ID del usuario
 *     responses:
 *       200:
 *         description: Usuario eliminado
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   description: Estado de la operaci n
 */
projectsController.sharedProjectsUserRemove = async (req, res) => {
  try {
    const { rowCount } = await databasePool.query({
      text: `DELETE FROM public.proyectos_usuarios pu USING public.proyectos p
        WHERE p.id = $2 AND pu.proyecto_id = p.id AND pu.id = $3 AND ${puedeAdministrarProyecto}`,
      values: [req.user.email, req.params.project, req.params.user_id],
    });
    if (!rowCount) return res.status(404).send({ message: 'Participante no disponible en este proyecto.' });
    return res.status(200).send({ status: 'Usuario eliminado' });
  } catch (error) {
    return res.status(400).send({ message: error.message });
  }
};

/**
 * Actualiza el rol de un usuario en un proyecto
 * @swagger
 * /projects/shared/{project}/user/{user_id}/update:
 *   post:
 *     tags: [Proyectos]
 *     summary: Actualiza el rol de un usuario en un proyecto
 *     description: Actualiza el rol de un usuario en un proyecto
 *     parameters:
 *       - in: path
 *         name: project
 *         required: true
 *         description: ID del proyecto
 *       - in: path
 *         name: user_id
 *         required: true
 *         description: ID del usuario
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               project:
 *                 type: integer
 *                 description: ID del proyecto
 *               user_id:
 *                 type: integer
 *                 description: ID del usuario
 *               rol:
 *                 type: string
 *                 description: Rol del usuario en el proyecto (administrar, revisar, aporta, ver)
 *     responses:
 *       200:
 *         description: Usuario actualizado
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   description: Estado de la operaci n
 * 
 */
projectsController.sharedProjectsUserUpdate = async (req, res) => {
  if (!rolesParticipante.has(req.body?.rol)) {
    return res.status(400).send({ message: 'El rol de participante no es válido.' });
  }

  try {
    const { rowCount } = await databasePool.query({
      text: `UPDATE public.proyectos_usuarios pu SET rol = $4 FROM public.proyectos p
        WHERE p.id = $2 AND pu.proyecto_id = p.id AND pu.id = $3 AND ${puedeAdministrarProyecto}`,
      values: [req.user.email, req.params.project, req.params.user_id, req.body.rol],
    });
    if (!rowCount) return res.status(404).send({ message: 'Participante no disponible en este proyecto.' });
    return res.status(200).send({ status: 'Usuario actualizado' });
  } catch (error) {
    return res.status(400).send({ message: error.message });
  }
};

projectsController.raisingProjectsUserList = async (req, res) => {
  if (!idValido(req.params.project)) return res.status(400).send({ message: 'Identificador no válido.' });

  if (!correoValido(req.body?.email))
    return res.status(400).send({ message: "Correo electrónico faltante" });

  let query = `
		SELECT l.*, l.nombre as title, media_array as path_media_folder, u.email, i.nombre, i.apellido, uc.email as email_curador, ic.nombre as nombre_curador, ic.apellido as apellido_curador
		from levantamientos l 
		inner join users u on l.usuario_id = u.email
		inner join users_info i on u.id = i.user_id
    inner join proyectos p on l.id_proyecto = p.id
		LEFT join users uc on l.id_curador = uc.email
		LEFT join users_info ic on uc.id = ic.user_id
		where u.email = $1 AND p.id = $2
	`;

  try {
    const { rows } = await databasePool.query({
      text: query,
      values: [req.body.email, req.params.project]
    });

    return res.status(200).send({
      total: rows.length,
      levantamientos: rows
    });
  } catch (error) {
    console.log(error);
    return res.status(400).send({
      status: "Error",
      error: error,
      message: error.message
    });
  }
};

/**
 * Obtiene la lista de proyectos pendientes de revisión de un usuario
 * 
 * @swagger
 * /projects/reviewer/list:
 *   post:
 *     tags: [Proyectos]
 *     summary: Obtiene la lista de proyectos pendientes de revisi n de un usuario
 *     description: Obtiene la lista de proyectos pendientes de revisi n de un usuario
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               email:
 *                 type: string 
 *                 description: Correo electrónico del usuario
 *               status:
 *                 type: string 
 *                 description: Estado del proyecto
 *     responses:
 *       200:
 *         description: OK
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 total:
 *                   type: integer
 *                   description: N  mero de proyectos pendientes
 *                 projects:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: integer
 *                         description: ID del proyecto
 *                       nombre:
 *                         type: string
 *                         description: Nombre del proyecto
 *                       ruta:
 *                         type: string
 *                         description: Ruta del proyecto
 *                       path_media_folder:
 *                         type: string
 *                         description: Ruta de la carpeta de medios del proyecto
 */
projectsController.reviewerProjects = async (req, res) => {
  try {
    if (!req.user.puedeRevisarProyectos) {
      return res.status(403).send({ message: 'Tu cuenta no puede revisar proyectos.' });
    }

    if (!estadoValido(req.body?.status, 'proyecto')) {
      return res.status(400).send({ message: 'El estado del filtro no es válido.' });
    }
    const page = paginaValida(req.body.page);
    if (page === null) return res.status(400).send({ message: 'La página debe ser un entero positivo válido.' });
    const limit = 12;
    const offset = (page - 1) * limit;
    const status = req.body.status || '';

    // Obtiene la lista de proyectos pendientes de revisi n de un usuario
    const query = `
      SELECT l.*,
            l.region AS ruta,
            CONCAT('apidev/', REPLACE(l.imagen,'./','')) AS path_media_folder,
            l.es_institucion,
            count(l2.id) as num_aportaciones
      FROM public.proyectos AS l
      LEFT JOIN public.levantamientos l2 on l2.id_proyecto = l.id
      WHERE l.status = $1
      GROUP BY l.id
      ORDER BY l.id DESC
      LIMIT  $2
      OFFSET $3
    `;

    // Obtiene el n  mero total de proyectos pendientes de revisi n de un usuario
    const countQuery = `
      SELECT COUNT(*) AS total
      FROM public.proyectos AS l
      WHERE l.status = $1
    `;

    const [{ rows: proyectos }, { rows: countRows }] = await Promise.all([
      databasePool.query({ text: query, values: [status, limit, offset] }),
      databasePool.query({ text: countQuery, values: [status] })
    ]);

    const total = Number(countRows[0].total);
    const totalPages = Math.ceil(total / limit)

    return res.status(200).send({
      pagination: {
        page,
        limit,
        total,
        totalPages
      },
      proyectos: proyectos
    });
  } catch (error) {
    console.log(error)
    return res.status(400).send({ message: error.message });
  }
}

/**
 * @swagger
 * /projects/status/{id}:
 *   post:
 *     tags: [Proyectos]
 *     summary: "Actualizar el estado de un proyecto"
 *     description: "Actualizar el estado de un proyecto"
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: ID del proyecto a actualizar    
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               status:
 *                 type: string 
 *               report:
 *                 type: string 
 *                 description: Reporte del curador
 *               notificado:
 *                 type: boolean
 *                 description: Indica si se ha notificado al curador
 *               user_id:
 *                 type: string
 *                 description: ID del curador
 *     responses:
 *       200:
 *         description: "Proyecto actualizado"
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 */
projectsController.reviewerProjectsStatus = async (req, res) => {
  const { status, report, es_notificado } = req.body || {};
  if (!['EN REVISION', 'APROBADO', 'RECHAZADO'].includes(status)) {
    return res.status(400).send({ message: 'El estado solicitado no es válido.' });
  }
  const envio = status === 'EN REVISION';
  if (!envio && !req.user.puedeRevisarProyectos) {
    return res.status(403).send({ message: 'Tu cuenta no puede revisar proyectos.' });
  }

  try {
    const consulta = envio ? {
      text: `UPDATE public.proyectos p
        SET status = 'EN REVISION', es_privada = true
        WHERE p.id = $2 AND p.activo = true AND ${puedeAdministrarProyecto}
          AND p.status IN ('SIN EVALUAR', 'RECHAZADO', 'APROBADO')`,
      values: [req.user.email, req.params.id],
    } : {
      text: `UPDATE public.proyectos p
        SET status = $3, id_curador = $1, fecha_aceptacion = CURRENT_TIMESTAMP,
          comentario_curador = COALESCE($4, p.comentario_curador),
          es_notificado = COALESCE($5, p.es_notificado), es_privada = ($3 <> 'APROBADO')
        WHERE p.id = $2 AND p.activo = true AND p.status = 'EN REVISION'`,
      values: [req.user.email, req.params.id, status, report ?? null, es_notificado ?? null],
    };
    const { rowCount } = await databasePool.query(consulta);
    if (!rowCount) return res.status(404).send({ message: 'Proyecto no disponible para este cambio.' });
    return res.status(200).send({ status: 'ok', message: 'Proyecto actualizado' });
  } catch (error) {
    return res.status(400).send({ message: error.message });
  }
};

module.exports = projectsController;
