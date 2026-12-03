// Fila del listado
export interface AlumnoCatalogo {
  i_CveAlumno: number;
  i_CveEmpresa: number;
  v_Nomina: string;
  v_Nombre: string;
  v_CURP: string | null;
  v_Puesto: string;
  b_Vigente: boolean;
}

// Respuesta paginada del listado
export interface AlumnosCatalogoResponse {
  datos: AlumnoCatalogo[];
  total: number;
  pagina: number;
  tamano: number;
  totalPaginas: number;
}

// Body de alta y edición
export interface AlumnoPostDto {
  i_CveEmpresa: number;
  v_Nomina: string;
  v_Nombre: string;
  v_CURP: string | null;
  v_Puesto: string;
  b_Vigente: boolean;
}

// Carga masiva
export interface AlumnoCargaFila {
  v_Nomina: string;
  v_Nombre: string;
  v_CURP: string;
  v_Puesto: string;
}

export interface AlumnoCargaMasivaDto {
  i_CveEmpresa: number;
  Alumnos: AlumnoCargaFila[];
}

export interface AlumnoCargaResultado {
  exito: boolean;
  totalProcesados: number;
  insertados: number;
  omitidos: number;
  errores: { v_Nomina: string | null; motivo: string }[];
}

// Forma de todos los errores 400 / 404 / 409
export interface ApiError {
  error: string;
}

export type VistaPersonal = "catalogo" | "historial";

export interface EntregableAlumno {
  i_CveAgendaEntregable: number;
  v_Entregable: string;
  v_Estatus: "ENTREGADO" | "PENDIENTE";
}

export interface HistorialAlumno {
  i_CveAlumnoAgenda: number;
  d_FechaInicio: string | null;
  d_Horas: number | null;
  v_Curso: string | null;
  v_Nomina: string | null;
  v_Puesto: string | null;
  v_Nombre: string | null;
  b_Asistio: boolean | null;
  v_EvTeorica: string | null;
  v_EvPractica: string | null;
  v_EvFinal: string | null;
  v_SolicitadoPor: string | null;
  v_OrdenCompra: string | null;
  entregables: EntregableAlumno[];
}

export interface HistorialAlumnosResponse {
  datos: HistorialAlumno[];
  total: number;
  pagina: number;
  tamano: number;
  totalPaginas: number;
}

export interface HistorialAlumnoPutDto {
  b_Asistio: boolean | null;
  v_EvTeorica: string | null;
  v_EvPractica: string | null;
  v_EvFinal: string | null;
  Entregables: { i_CveAgendaEntregable: number; b_Entregado: boolean }[];
}

// Resumen del historial de alumnos por empresa
export interface HistorialResumenDto {
  i_Cursos: number;
  i_Alumnos: number;
  i_Inscripciones: number;
  i_Aprobados: number;
  i_Reprobados: number;
  i_SinEvaluar: number;
}

// 1.1 Cursos de la empresa (búsqueda manual en carga masiva de historial)
export interface CursoHistorialSesion {
  i_Sesion: number;
  d_FechaHoraInicio: string;
  d_FechaHoraFin: string;
  v_Titular?: string | null;
  v_Apoyo?: string | null;
}

export interface CursoHistorial {
  i_CveServAgendaDet: number;
  d_FechaInicio: string | null;   // fecha de la 1ª sesión vigente
  v_Curso: string;
  i_Inscritos: number;
  v_Titular: string | null;
  v_Horario: string | null;
  Sesiones: CursoHistorialSesion[];
  Entregables: { i_CveAgendaEntregable: number; v_Entregable: string }[];
}

// 1.2 y 1.3 Carga masiva de historial (validar e importar)
export interface CargaHistorialPayload {
  i_CveEmpresa: number;
  Cursos: CargaHistorialCurso[];
}

export interface CargaHistorialCurso {
  i_Grupo: number;                      // índice del grupo en el front (0,1,2…)
  d_FechaInicio: string | null;         // yyyy-MM-dd leída del Excel
  v_Curso: string | null;               // nombre del curso tal como viene en el Excel (trim)
  i_CveServAgendaDet: number | null;    // null = detección automática; número = curso elegido a mano
  Alumnos: CargaHistorialAlumno[];
}

export interface CargaHistorialAlumno {
  i_Renglon: number;                    // número de fila real del Excel (encabezado = 1)
  v_Nomina: string | null;
  v_EvTeorica: string | null;
  v_EvPractica: string | null;
  v_EvFinal: string | null;
  Entregables: Record<string, string | null>; // { "DIPLOMA": "ENTREGADO", "DC-3": "N/A", ... } encabezado original → valor
}

export interface CargaHistorialResultado {
  b_Importado: boolean;
  i_CursosValidos: number;
  i_CursosNoValidos: number;
  i_AlumnosDetectados: number;
  i_AlumnosActualizados: number;
  Cursos: CargaHistorialCursoResultado[];
}

export interface CargaHistorialCursoResultado {
  i_Grupo: number;
  d_FechaExcel: string | null;
  v_CursoExcel: string | null;
  b_Valido: boolean;
  b_Manual: boolean;
  v_Motivo: string | null;              // por qué no es válido
  i_CveServAgendaDet: number | null;    // curso detectado/elegido
  d_FechaInicio: string | null;
  v_Curso: string | null;
  i_Detectados: number;                 // renglones válidos que coinciden con inscritos
  i_Inscritos: number;
  i_Renglones: number;                  // renglones del grupo en el Excel
  v_ColumnasIgnoradas: string[];        // columnas de entregable que el curso no tiene
  Errores: { i_Renglon: number; v_Nomina: string | null; v_Motivo: string }[];
}

export interface CursoAltaHistorial {
  i_CveServAgendaDet: number;
  d_FechaInicio: string | null;
  v_Curso: string;
  v_NoCotizacionGI: string | null;
  v_NoOrdenCompraCliente: string | null;
  i_NumAlumnos: number | null; // cupo; null = sin límite
  i_Inscritos: number;
  Entregables: { i_CveAgendaEntregable: number; v_Entregable: string }[];
}

export interface HistorialAlumnoPostDto {
  i_CveServAgendaDet: number;
  v_Nomina: string;
  b_Asistio: boolean | null;
  v_EvTeorica: string | null;
  v_EvPractica: string | null;
  v_EvFinal: "APROBADO" | "NO APROBADO" | null;
  Entregables: { i_CveAgendaEntregable: number; b_Entregado: boolean }[];
}


