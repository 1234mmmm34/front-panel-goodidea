import { apiClient } from "@/lib/api-client";
import type {
  AsistenciaCalificacion,
  AsistenciaCalificacionResultado,
  AsistenciaCalificarBody,
  AsistenciaInscribirBody,
  AsistenciaInscripcion,
  AsistenciaInscripcionResultado,
  AsistenciaRegistro,
  AsistenciaResultado,
  AsistenciaSesion,
  AsistenciaSincronizarBody,
} from "@/types/asistencia";

const MAX_LOTE_SINCRONIZAR = 2000;
const MAX_LOTE_INSCRIBIR = 500;

export const fechaLocalSinZona = (d = new Date()): string => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(
    d.getHours()
  )}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

const RE_FECHA_LOCAL_SIN_ZONA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

export const normalizarFechaLocalSinZona = (
  valor: string | null | undefined
): string => {
  if (!valor) return fechaLocalSinZona();
  if (RE_FECHA_LOCAL_SIN_ZONA.test(valor)) return valor;
  const parsed = new Date(valor);
  if (!Number.isNaN(parsed.getTime())) {
    return fechaLocalSinZona(parsed);
  }
  return fechaLocalSinZona();
};

export const fechaLocalYYYYMMDD = (d = new Date()): string => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export const AsistenciaService = {
  /**
   * GET api/asistencia/paquete?fechaInicio=YYYY-MM-DD&fechaFin=YYYY-MM-DD
   */
  async obtenerPaquete(
    fechaInicio?: string,
    fechaFin?: string
  ): Promise<AsistenciaSesion[]> {
    const params: Record<string, string> = {};
    if (fechaInicio) params.fechaInicio = fechaInicio;
    if (fechaFin) params.fechaFin = fechaFin;

    const resp = await apiClient.get<AsistenciaSesion[]>("asistencia/paquete", {
      params,
    });
    return Array.isArray(resp.data) ? resp.data : [];
  },

  /**
   * POST api/asistencia/sincronizar (en lotes de hasta 2000 registros).
   * Propaga errores de red para que el orquestador mantenga la cola intacta.
   */
  async sincronizarRegistros(
    registros: AsistenciaRegistro[]
  ): Promise<AsistenciaResultado[]> {
    if (registros.length === 0) return [];

    const resultados: AsistenciaResultado[] = [];
    for (let i = 0; i < registros.length; i += MAX_LOTE_SINCRONIZAR) {
      const lote = registros.slice(i, i + MAX_LOTE_SINCRONIZAR).map((r) => ({
        ...r,
        d_FechaCaptura: normalizarFechaLocalSinZona(r.d_FechaCaptura),
      }));
      const body: AsistenciaSincronizarBody = { registros: lote };
      const resp = await apiClient.post<AsistenciaResultado[]>(
        "asistencia/sincronizar",
        body
      );
      if (Array.isArray(resp.data)) {
        resultados.push(...resp.data);
      }
    }
    return resultados;
  },

  /**
   * POST api/asistencia/inscribir (en lotes de hasta 500 inscripciones).
   * Propaga errores de red para permitir respaldo offline.
   */
  async inscribirAlumnos(
    inscripciones: AsistenciaInscripcion[]
  ): Promise<AsistenciaInscripcionResultado[]> {
    if (inscripciones.length === 0) return [];

    const resultados: AsistenciaInscripcionResultado[] = [];
    for (let i = 0; i < inscripciones.length; i += MAX_LOTE_INSCRIBIR) {
      const lote = inscripciones.slice(i, i + MAX_LOTE_INSCRIBIR).map((ins) => ({
        ...ins,
        d_FechaCaptura: normalizarFechaLocalSinZona(ins.d_FechaCaptura),
      }));
      const body: AsistenciaInscribirBody = { inscripciones: lote };
      const resp = await apiClient.post<AsistenciaInscripcionResultado[]>(
        "asistencia/inscribir",
        body
      );
      if (Array.isArray(resp.data)) {
        resultados.push(...resp.data);
      }
    }
    return resultados;
  },

  /**
   * POST api/asistencia/calificar (en lotes de hasta 2000 calificaciones).
   * Propaga errores de red para que el orquestador mantenga la cola local intacta.
   */
  async calificarAlumnos(
    calificaciones: AsistenciaCalificacion[]
  ): Promise<AsistenciaCalificacionResultado[]> {
    if (calificaciones.length === 0) return [];

    const resultados: AsistenciaCalificacionResultado[] = [];
    for (let i = 0; i < calificaciones.length; i += MAX_LOTE_SINCRONIZAR) {
      const lote = calificaciones.slice(i, i + MAX_LOTE_SINCRONIZAR).map((c) => ({
        i_CveAlumnoAgenda: c.i_CveAlumnoAgenda,
        v_EvTeorica: c.v_EvTeorica,
        v_EvPractica: c.v_EvPractica,
        v_EvFinal: c.v_EvFinal,
        Entregables: c.Entregables,
        d_FechaCaptura: normalizarFechaLocalSinZona(c.d_FechaCaptura),
      }));
      const body: AsistenciaCalificarBody = { calificaciones: lote };
      const resp = await apiClient.post<AsistenciaCalificacionResultado[]>(
        "asistencia/calificar",
        body
      );
      if (Array.isArray(resp.data)) {
        resultados.push(...resp.data);
      }
    }
    return resultados;
  },
};
