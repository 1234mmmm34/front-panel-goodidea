import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type {
  AsistenciaAlumno,
  AsistenciaCalificacion,
  AsistenciaInscripcionLocal,
  AsistenciaInscripcionResultado,
  AsistenciaRegistro,
  AsistenciaSesion,
} from "@/types/asistencia";

interface AsistenciaDBSchema extends DBSchema {
  sesiones: {
    key: number;
    value: AsistenciaSesion;
  };
  cola: {
    key: string;
    value: AsistenciaRegistro;
  };
  meta: {
    key: string;
    value: string;
  };
  inscripciones: {
    key: string;
    value: AsistenciaInscripcionLocal;
  };
  calificaciones: {
    key: number;
    value: AsistenciaCalificacion;
  };
}

const DB_NAME = "asistencia-gi";
const DB_VERSION = 3;

let dbPromise: Promise<IDBPDatabase<AsistenciaDBSchema>> | null = null;

function getDB(): Promise<IDBPDatabase<AsistenciaDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<AsistenciaDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("sesiones")) {
          db.createObjectStore("sesiones", { keyPath: "i_CveAgendaDetalle" });
        }
        if (!db.objectStoreNames.contains("cola")) {
          db.createObjectStore("cola");
        }
        if (!db.objectStoreNames.contains("meta")) {
          db.createObjectStore("meta");
        }
        if (!db.objectStoreNames.contains("inscripciones")) {
          db.createObjectStore("inscripciones", { keyPath: "v_IdLocal" });
        }
        if (!db.objectStoreNames.contains("calificaciones")) {
          db.createObjectStore("calificaciones", {
            keyPath: "i_CveAlumnoAgenda",
          });
        }
      },
    });
  }
  return dbPromise;
}

export function claveCola(
  i_CveAlumnoAgenda: number,
  i_CveAgendaDetalle: number
): string {
  return `${i_CveAlumnoAgenda}-${i_CveAgendaDetalle}`;
}

export async function obtenerTodasSesiones(): Promise<AsistenciaSesion[]> {
  const db = await getDB();
  return db.getAll("sesiones");
}

function construirAlumnoTemporal(
  insc: AsistenciaInscripcionLocal
): AsistenciaAlumno {
  return {
    i_CveAlumnoAgenda: insc.i_CveAlumnoAgendaTemp,
    v_Nomina: insc.v_Nomina,
    v_Nombre: insc.v_Nombre,
    v_Puesto: insc.v_Puesto,
    b_Asistio: null,
    d_FechaCaptura: null,
    v_IdLocal: insc.v_IdLocal,
    b_PendienteInscripcion: true,
  };
}

function normalizarNomina(nomina: string | null | undefined): string {
  return (nomina ?? "").trim().toUpperCase();
}

/**
 * Reemplaza únicamente las sesiones cuyas fechas (YYYY-MM-DD) caen dentro de [fechaInicio, fechaFin].
 * La cola nunca se borra por una descarga.
 * Vuelve a agregar a los inscritos los alumnos de `inscripciones` que sigan pendientes.
 */
function aplicarCalificacionEnAlumno(
  al: AsistenciaAlumno,
  cal: AsistenciaCalificacion
): AsistenciaAlumno {
  const mapaEnt = new Map(
    cal.Entregables.map((e) => [e.i_CveAgendaEntregable, e.b_Entregado])
  );
  const entregables = (al.entregables ?? []).map((e) => {
    if (!mapaEnt.has(e.i_CveAgendaEntregable)) return e;
    return {
      ...e,
      v_Estatus: (mapaEnt.get(e.i_CveAgendaEntregable)
        ? "ENTREGADO"
        : "PENDIENTE") as "ENTREGADO" | "PENDIENTE",
    };
  });

  return {
    ...al,
    v_EvTeorica: cal.v_EvTeorica,
    v_EvPractica: cal.v_EvPractica,
    v_EvFinal: cal.v_EvFinal,
    entregables,
  };
}

export async function reemplazarSesionesRango(
  fechaInicio: string,
  fechaFin: string,
  nuevas: AsistenciaSesion[]
): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(
    ["sesiones", "inscripciones", "cola", "calificaciones"],
    "readwrite"
  );
  const store = tx.objectStore("sesiones");
  const inscStore = tx.objectStore("inscripciones");
  const colaStore = tx.objectStore("cola");
  const calStore = tx.objectStore("calificaciones");
  const [existentes, pendientes, colaActual, calificacionesActuales] =
    await Promise.all([
      store.getAll(),
      inscStore.getAll(),
      colaStore.getAll(),
      calStore.getAll(),
    ]);

  const mapaCola = new Map<string, AsistenciaRegistro>();
  for (const reg of colaActual) {
    mapaCola.set(claveCola(reg.i_CveAlumnoAgenda, reg.i_CveAgendaDetalle), reg);
  }

  const mapaCalif = new Map<number, AsistenciaCalificacion>();
  for (const cal of calificacionesActuales) {
    mapaCalif.set(cal.i_CveAlumnoAgenda, cal);
  }

  for (const s of existentes) {
    const fechaDia = (s.d_FechaHoraInicio || "").slice(0, 10);
    if (fechaDia >= fechaInicio && fechaDia <= fechaFin) {
      await store.delete(s.i_CveAgendaDetalle);
    }
  }

  for (const s of nuevas) {
    const inscritos = [...(s.inscritos ?? [])];
    for (const pend of pendientes) {
      if (pend.i_CveServAgendaDet !== s.i_CveServAgendaDet) continue;
      const nomPend = normalizarNomina(pend.v_Nomina);
      const yaExiste = inscritos.some(
        (al) =>
          al.i_CveAlumnoAgenda === pend.i_CveAlumnoAgendaTemp ||
          al.v_IdLocal === pend.v_IdLocal ||
          (nomPend && normalizarNomina(al.v_Nomina) === nomPend)
      );
      if (!yaExiste) {
        inscritos.push(construirAlumnoTemporal(pend));
      }
    }

    const inscritosActualizados = inscritos.map((al) => {
      let resultado = al;
      const enCola = mapaCola.get(
        claveCola(al.i_CveAlumnoAgenda, s.i_CveAgendaDetalle)
      );
      if (enCola) {
        resultado = {
          ...resultado,
          b_Asistio: enCola.b_Asistio,
          d_FechaCaptura: enCola.d_FechaCaptura,
        };
      }
      const cal = mapaCalif.get(al.i_CveAlumnoAgenda);
      if (cal) {
        resultado = aplicarCalificacionEnAlumno(resultado, cal);
      }
      return resultado;
    });

    await store.put({ ...s, inscritos: inscritosActualizados });
  }

  await tx.done;
}

export async function obtenerCola(): Promise<AsistenciaRegistro[]> {
  const db = await getDB();
  return db.getAll("cola");
}

export async function guardarEnCola(registro: AsistenciaRegistro): Promise<void> {
  const db = await getDB();
  const key = claveCola(registro.i_CveAlumnoAgenda, registro.i_CveAgendaDetalle);
  await db.put("cola", registro, key);
}

export async function guardarVariosEnCola(
  registros: AsistenciaRegistro[]
): Promise<void> {
  if (registros.length === 0) return;
  const db = await getDB();
  const tx = db.transaction("cola", "readwrite");
  const store = tx.objectStore("cola");
  for (const registro of registros) {
    const key = claveCola(registro.i_CveAlumnoAgenda, registro.i_CveAgendaDetalle);
    await store.put(registro, key);
  }
  await tx.done;
}

/**
 * Aplica en `sesiones` los registros aceptados (OK) antes de borrarlos de `cola`.
 */
export async function aplicarRegistrosOkEnSesiones(
  registrosOk: AsistenciaRegistro[]
): Promise<void> {
  if (registrosOk.length === 0) return;
  const db = await getDB();
  const tx = db.transaction("sesiones", "readwrite");
  const store = tx.objectStore("sesiones");

  const porSesion = new Map<number, Map<number, AsistenciaRegistro>>();
  for (const reg of registrosOk) {
    let mapa = porSesion.get(reg.i_CveAgendaDetalle);
    if (!mapa) {
      mapa = new Map<number, AsistenciaRegistro>();
      porSesion.set(reg.i_CveAgendaDetalle, mapa);
    }
    mapa.set(reg.i_CveAlumnoAgenda, reg);
  }

  for (const [idSesion, mapaAlumnos] of porSesion.entries()) {
    const sesion = await store.get(idSesion);
    if (!sesion) continue;
    let modificado = false;
    const inscritos = (sesion.inscritos ?? []).map((al) => {
      const reg = mapaAlumnos.get(al.i_CveAlumnoAgenda);
      if (!reg) return al;
      modificado = true;
      return {
        ...al,
        b_Asistio: reg.b_Asistio,
        d_FechaCaptura: reg.d_FechaCaptura,
      };
    });
    if (modificado) {
      await store.put({ ...sesion, inscritos });
    }
  }

  await tx.done;
}

/**
 * Elimina de la cola los registros ya procesados (OK o RECHAZADO).
 * Solo borra si la `d_FechaCaptura` (y valor) en la cola coincide exactamente con lo enviado.
 */
export async function eliminarDeColaSincronizados(
  registrosEnviados: AsistenciaRegistro[]
): Promise<void> {
  if (registrosEnviados.length === 0) return;
  const db = await getDB();
  const tx = db.transaction("cola", "readwrite");
  const store = tx.objectStore("cola");

  for (const reg of registrosEnviados) {
    const key = claveCola(reg.i_CveAlumnoAgenda, reg.i_CveAgendaDetalle);
    const actual = await store.get(key);
    if (
      actual &&
      actual.d_FechaCaptura === reg.d_FechaCaptura &&
      actual.b_Asistio === reg.b_Asistio
    ) {
      await store.delete(key);
    }
  }

  await tx.done;
}

export async function obtenerUltimaDescarga(): Promise<string | null> {
  const db = await getDB();
  const val = await db.get("meta", "ultimaDescarga");
  return val ?? null;
}

export async function guardarUltimaDescarga(fechaLocal: string): Promise<void> {
  const db = await getDB();
  await db.put("meta", fechaLocal, "ultimaDescarga");
}

export async function obtenerInscripciones(): Promise<
  AsistenciaInscripcionLocal[]
> {
  const db = await getDB();
  return db.getAll("inscripciones");
}

export async function agregarAlumnoASesionesCurso(
  i_CveServAgendaDet: number,
  alumno: AsistenciaAlumno
): Promise<void> {
  const db = await getDB();
  const tx = db.transaction("sesiones", "readwrite");
  const store = tx.objectStore("sesiones");
  const todas = await store.getAll();
  const nomNuevo = normalizarNomina(alumno.v_Nomina);

  for (const s of todas) {
    if (s.i_CveServAgendaDet !== i_CveServAgendaDet) continue;
    const inscritos = [...(s.inscritos ?? [])];
    const yaExiste = inscritos.some(
      (al) =>
        al.i_CveAlumnoAgenda === alumno.i_CveAlumnoAgenda ||
        (nomNuevo && normalizarNomina(al.v_Nomina) === nomNuevo)
    );
    if (!yaExiste) {
      inscritos.push(alumno);
      await store.put({ ...s, inscritos });
    }
  }

  await tx.done;
}

export async function guardarInscripcionOffline(
  inscripcion: AsistenciaInscripcionLocal
): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(["inscripciones", "sesiones"], "readwrite");
  await tx.objectStore("inscripciones").put(inscripcion);

  const sesStore = tx.objectStore("sesiones");
  const todas = await sesStore.getAll();
  const alumnoTemp = construirAlumnoTemporal(inscripcion);
  const nomPend = normalizarNomina(inscripcion.v_Nomina);

  for (const s of todas) {
    if (s.i_CveServAgendaDet !== inscripcion.i_CveServAgendaDet) continue;
    const inscritos = [...(s.inscritos ?? [])];
    const yaExiste = inscritos.some(
      (al) =>
        al.i_CveAlumnoAgenda === inscripcion.i_CveAlumnoAgendaTemp ||
        al.v_IdLocal === inscripcion.v_IdLocal ||
        (nomPend && normalizarNomina(al.v_Nomina) === nomPend)
    );
    if (!yaExiste) {
      inscritos.push(alumnoTemp);
      await sesStore.put({ ...s, inscritos });
    }
  }

  await tx.done;
}

export async function aplicarResultadoInscripcionOK(
  v_IdLocal: string,
  resultado: AsistenciaInscripcionResultado
): Promise<void> {
  if (resultado.i_CveAlumnoAgenda == null) return;
  const realId = resultado.i_CveAlumnoAgenda;
  const db = await getDB();
  const tx = db.transaction(
    ["inscripciones", "sesiones", "cola"],
    "readwrite"
  );
  const inscStore = tx.objectStore("inscripciones");
  const sesStore = tx.objectStore("sesiones");
  const colaStore = tx.objectStore("cola");

  const insc = await inscStore.get(v_IdLocal);
  const tempId = insc?.i_CveAlumnoAgendaTemp;

  const todasSesiones = await sesStore.getAll();
  for (const s of todasSesiones) {
    if (insc && s.i_CveServAgendaDet !== insc.i_CveServAgendaDet) continue;
    let modificado = false;
    const inscritosActualizados: AsistenciaAlumno[] = [];
    for (const al of s.inscritos ?? []) {
      const esMatch =
        al.v_IdLocal === v_IdLocal ||
        (tempId !== undefined && al.i_CveAlumnoAgenda === tempId);
      if (esMatch) {
        modificado = true;
        inscritosActualizados.push({
          i_CveAlumnoAgenda: realId,
          v_Nomina: al.v_Nomina ?? resultado.v_Nomina ?? null,
          v_Nombre: resultado.v_Nombre ?? al.v_Nombre,
          v_Puesto: resultado.v_Puesto ?? al.v_Puesto,
          b_Asistio: al.b_Asistio,
          d_FechaCaptura: al.d_FechaCaptura,
        });
      } else {
        inscritosActualizados.push(al);
      }
    }
    if (modificado) {
      await sesStore.put({ ...s, inscritos: inscritosActualizados });
    }
  }

  if (tempId !== undefined) {
    const colaActual = await colaStore.getAll();
    for (const reg of colaActual) {
      if (reg.i_CveAlumnoAgenda === tempId) {
        await colaStore.delete(claveCola(tempId, reg.i_CveAgendaDetalle));
        await colaStore.put(
          { ...reg, i_CveAlumnoAgenda: realId },
          claveCola(realId, reg.i_CveAgendaDetalle)
        );
      }
    }
  }

  await inscStore.delete(v_IdLocal);
  await tx.done;
}

export async function aplicarResultadoInscripcionRechazado(
  v_IdLocal: string
): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(
    ["inscripciones", "sesiones", "cola"],
    "readwrite"
  );
  const inscStore = tx.objectStore("inscripciones");
  const sesStore = tx.objectStore("sesiones");
  const colaStore = tx.objectStore("cola");

  const insc = await inscStore.get(v_IdLocal);
  const tempId = insc?.i_CveAlumnoAgendaTemp;

  const todasSesiones = await sesStore.getAll();
  for (const s of todasSesiones) {
    if (insc && s.i_CveServAgendaDet !== insc.i_CveServAgendaDet) continue;
    const filtrados = (s.inscritos ?? []).filter(
      (al) =>
        al.v_IdLocal !== v_IdLocal &&
        (tempId === undefined || al.i_CveAlumnoAgenda !== tempId)
    );
    if (filtrados.length !== (s.inscritos ?? []).length) {
      await sesStore.put({ ...s, inscritos: filtrados });
    }
  }

  if (tempId !== undefined) {
    const colaActual = await colaStore.getAll();
    for (const reg of colaActual) {
      if (reg.i_CveAlumnoAgenda === tempId) {
        await colaStore.delete(claveCola(tempId, reg.i_CveAgendaDetalle));
      }
    }
  }

  await inscStore.delete(v_IdLocal);
  await tx.done;
}

export async function obtenerCalificaciones(): Promise<
  AsistenciaCalificacion[]
> {
  const db = await getDB();
  return db.getAll("calificaciones");
}

export async function guardarCalificaciones(
  lista: AsistenciaCalificacion[]
): Promise<void> {
  if (lista.length === 0) return;
  const db = await getDB();
  const tx = db.transaction("calificaciones", "readwrite");
  const store = tx.objectStore("calificaciones");
  for (const item of lista) {
    await store.put(item);
  }
  await tx.done;
}

export async function aplicarCalificacionesOkEnSesiones(
  lista: AsistenciaCalificacion[]
): Promise<void> {
  if (lista.length === 0) return;
  const db = await getDB();
  const tx = db.transaction("sesiones", "readwrite");
  const store = tx.objectStore("sesiones");
  const todas = await store.getAll();

  const porCurso = new Map<number, Map<number, AsistenciaCalificacion>>();
  for (const cal of lista) {
    let mapa = porCurso.get(cal.i_CveServAgendaDet);
    if (!mapa) {
      mapa = new Map<number, AsistenciaCalificacion>();
      porCurso.set(cal.i_CveServAgendaDet, mapa);
    }
    mapa.set(cal.i_CveAlumnoAgenda, cal);
  }

  for (const s of todas) {
    const mapa = porCurso.get(s.i_CveServAgendaDet);
    if (!mapa) continue;
    let modificado = false;
    const inscritos = (s.inscritos ?? []).map((al) => {
      const cal = mapa.get(al.i_CveAlumnoAgenda);
      if (!cal) return al;
      modificado = true;
      return aplicarCalificacionEnAlumno(al, cal);
    });
    if (modificado) {
      await store.put({ ...s, inscritos });
    }
  }

  await tx.done;
}

export async function eliminarCalificacionesSincronizadas(
  enviadas: AsistenciaCalificacion[]
): Promise<void> {
  if (enviadas.length === 0) return;
  const db = await getDB();
  const tx = db.transaction("calificaciones", "readwrite");
  const store = tx.objectStore("calificaciones");
  for (const env of enviadas) {
    const actual = await store.get(env.i_CveAlumnoAgenda);
    if (actual && actual.d_FechaCaptura === env.d_FechaCaptura) {
      await store.delete(env.i_CveAlumnoAgenda);
    }
  }
  await tx.done;
}

export async function eliminarCalificacion(
  i_CveAlumnoAgenda: number
): Promise<void> {
  const db = await getDB();
  await db.delete("calificaciones", i_CveAlumnoAgenda);
}
