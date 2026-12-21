function permisoRevision(registro, estadoPendiente = "SIN EVALUAR") {
  return `EXISTS (
    SELECT 1 FROM public.proyectos proyecto
    WHERE proyecto.id = ${registro}.id_proyecto
      AND (
        proyecto.id_propietario = $1
        OR (
          (${registro}.id_curador = $1 OR (${registro}.id_curador IS NULL AND ${registro}.status = '${estadoPendiente}'))
          AND EXISTS (
            SELECT 1 FROM public.proyectos_usuarios participante
            WHERE participante.proyecto_id = proyecto.id
              AND participante.correo = $1
              AND participante.rol IN ('administrar', 'revisar')
          )
        )
      )
  )`;
}

module.exports = { permisoRevision };
