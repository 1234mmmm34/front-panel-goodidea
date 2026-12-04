export interface EntregableAlumnoAsistencia {
  i_CveAgendaEntregable: number;
  v_Entregable: string;
  v_Estatus: "ENTREGADO" | "PENDIENTE";
}

export interface AsistenciaAlumno {
  i_CveAlumnoAgenda: number;
  v_Nomina: string | null;
  v_Nombre: string | null;
  v_Puesto: string | null;
  b_Asistio: boolean | null; // null = aún no capturado
  d_FechaCaptura: string | null;
  v_IdLocal?: string;
  b_PendienteInscripcion?: boolean;
  b_AsistioCurso?: boolean | null;
  v_EvTeorica?: string | null;
  v_EvPractica?: string | null;
  v_EvFinal?: string | null;
  entregables?: EntregableAlumnoAsistencia[];
}

export interface AsistenciaSesion {
  i_CveAgenda: number;
  i_CveServAgendaDet: number; // curso
  i_CveAgendaDetalle: number; // sesión
  i_NumSesion: number; // "Sesión X de N"
  i_TotalSesiones: number;
  i_CveEmpresa: number;
  i_NumAlumnos: number | null; // cupo; null = sin límite
  d_FechaHoraInicio: string;
  d_FechaHoraFin: string;
  d_HabilitaDesde: string; // inicio - 30 min
  d_HabilitaHasta: string; // EXCLUSIVO: 00:00 del día siguiente al fin
  d_FinCurso: string | null; // fecha y hora de fin de la última sesión vigente del curso
  i_PendientesOtrosDias: number; // asistencias sin capturar del curso en sesiones de otros días
  v_Servicio: string | null;
  v_Empresa: string | null;
  v_Planta: string | null;
  v_Area: string | null;
  v_Titular: string | null;
  v_Apoyo: string | null;
  inscritos: AsistenciaAlumno[];
}

export interface AsistenciaRegistro {
  i_CveAlumnoAgenda: number;
  i_CveAgendaDetalle: number;
  b_Asistio: boolean;
  d_FechaCaptura: string; // hora LOCAL del teléfono, SIN zona: "2026-11-20T08:05:12"
}

export interface AsistenciaSincronizarBody {
  registros: AsistenciaRegistro[]; // máx 2000
}

export interface AsistenciaResultado {
  i_CveAlumnoAgenda: number | null;
  i_CveAgendaDetalle: number | null;
  d_FechaCaptura: string | null;
  v_Estatus: "OK" | "RECHAZADO";
  v_Motivo: string | null;
}

export type EstadoSesion = "HABILITADA" | "PROXIMA" | "CERRADA";

export interface CursoAsistenciaDia {
  i_CveServAgendaDet: number;
  v_Servicio: string;
  v_Empresa: string | null;
  v_Planta: string | null;
  v_Area: string | null;
  sesiones: AsistenciaSesion[];
  sesionEnPuerta: AsistenciaSesion;
  estadoEnPuerta: EstadoSesion;
  totalInscritos: number;
  totalPresentes: number;
  sinSincronizar: number;
}

export interface AsistenciaInscripcion {
  v_IdLocal: string; // crypto.randomUUID()
  i_CveServAgendaDet: number;
  v_Nomina: string;
  v_Nombre: string | null; // solo cuando se captura sin conexión
  v_CURP: string | null;
  v_Puesto: string | null;
  b_Vigente: boolean;
  d_FechaCaptura: string; // fechaLocalSinZona()
}

export interface AsistenciaInscripcionLocal extends AsistenciaInscripcion {
  i_CveAlumnoAgendaTemp: number; // negativo temporal mientras sincroniza
}

export interface AsistenciaInscribirBody {
  inscripciones: AsistenciaInscripcion[];
}

export interface AsistenciaInscripcionResultado {
  v_IdLocal: string | null;
  i_CveServAgendaDet: number | null;
  v_Nomina: string | null;
  v_Estatus: "OK" | "RECHAZADO";
  v_Motivo: string | null;
  i_CveAlumnoAgenda: number | null; // real, cuando OK
  v_Nombre: string | null; // del catálogo (manda sobre lo capturado)
  v_Puesto: string | null;
  b_AltaCatalogo: boolean;
  b_YaInscrito: boolean;
}

export interface AsistenciaCalificacion {
  i_CveAlumnoAgenda: number;
  i_CveServAgendaDet: number; // solo local (para agrupar); no se envía al backend
  v_EvTeorica: string | null;
  v_EvPractica: string | null;
  v_EvFinal: "APROBADO" | "NO APROBADO" | null;
  Entregables: { i_CveAgendaEntregable: number; b_Entregado: boolean }[];
  d_FechaCaptura: string;
}

export interface AsistenciaCalificacionPayload {
  i_CveAlumnoAgenda: number;
  v_EvTeorica: string | null;
  v_EvPractica: string | null;
  v_EvFinal: "APROBADO" | "NO APROBADO" | null;
  Entregables: { i_CveAgendaEntregable: number; b_Entregado: boolean }[];
  d_FechaCaptura: string;
}

export interface AsistenciaCalificarBody {
  calificaciones: AsistenciaCalificacionPayload[];
}

export interface AsistenciaCalificacionResultado {
  i_CveAlumnoAgenda: number | null;
  d_FechaCaptura: string | null;
  v_Estatus: "OK" | "RECHAZADO";
  v_Motivo: string | null;
}

export interface AsistenciaRechazoItem {
  tipo: "asistencia" | "inscripcion" | "calificacion";
  v_Motivo: string | null;
  i_CveAlumnoAgenda?: number | null;
  i_CveAgendaDetalle?: number | null;
  i_CveServAgendaDet?: number | null;
  v_Nomina?: string | null;
  v_Nombre?: string | null;
  v_Servicio?: string | null;
}
