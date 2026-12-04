"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, UserPlus } from "lucide-react";
import { useNetwork } from "@/context/NetworkContext";
import { useToast } from "@/context/ToastContext";
import { AppLayout } from "@/components/layout/AppLayout";
import { BannerRechazados } from "@/components/asistencia/BannerRechazados";
import { CursoAsistenciaCard } from "@/components/asistencia/CursoAsistenciaCard";
import { DetalleSesionView } from "@/components/asistencia/DetalleSesionView";
import { ModalAgregarAlumnoCurso } from "@/components/asistencia/ModalAgregarAlumnoCurso";
import { DateRangePickerPopover } from "@/components/ui/DateRangePickerPopover";
import {
  aplicarCalificacionesOkEnSesiones,
  aplicarRegistrosOkEnSesiones,
  aplicarResultadoInscripcionOK,
  aplicarResultadoInscripcionRechazado,
  claveCola,
  eliminarCalificacion,
  eliminarCalificacionesSincronizadas,
  eliminarDeColaSincronizados,
  guardarCalificaciones,
  guardarEnCola,
  guardarUltimaDescarga,
  guardarVariosEnCola,
  obtenerCalificaciones,
  obtenerCola,
  obtenerInscripciones,
  obtenerTodasSesiones,
  obtenerUltimaDescarga,
  reemplazarSesionesRango,
} from "@/lib/asistencia-db";
import {
  agruparCursosPorDia,
  asistenciaCompletaCurso,
  estadoCalificacionCurso,
  formatearActualizado,
  formatearFechaVisible,
  puedeCalificar,
} from "@/lib/asistencia-utils";
import { formatearFechaTexto } from "@/lib/date-utils";
import {
  AsistenciaService,
  fechaLocalSinZona,
  fechaLocalYYYYMMDD,
} from "@/services/asistencia.service";
import type {
  AsistenciaCalificacion,
  AsistenciaInscripcion,
  AsistenciaInscripcionLocal,
  AsistenciaRechazoItem,
  AsistenciaRegistro,
  AsistenciaSesion,
  CursoAsistenciaDia,
} from "@/types/asistencia";

function obtenerHoyYManana() {
  const dHoy = new Date();
  const dManana = new Date(dHoy);
  dManana.setDate(dManana.getDate() + 1);
  return {
    hoy: fechaLocalYYYYMMDD(dHoy),
    manana: fechaLocalYYYYMMDD(dManana),
  };
}

export default function AsistenciaPage() {
  const { online } = useNetwork();
  const { toast, confirmModal } = useToast();
  const [sesiones, setSesiones] = useState<AsistenciaSesion[]>([]);
  const [sesionesRango, setSesionesRango] = useState<AsistenciaSesion[] | null>(
    null
  );
  const [cola, setCola] = useState<AsistenciaRegistro[]>([]);
  const [inscripciones, setInscripciones] = useState<AsistenciaInscripcionLocal[]>([]);
  const [calificaciones, setCalificaciones] = useState<AsistenciaCalificacion[]>([]);
  const [vistaCurso, setVistaCurso] = useState<"asistencia" | "calificacion">(
    "asistencia"
  );
  const [ultimaDescarga, setUltimaDescarga] = useState<string | null>(null);
  const [cargandoInicial, setCargandoInicial] = useState<boolean>(true);
  const [sincronizando, setSincronizando] = useState<boolean>(false);
  const [rechazados, setRechazados] = useState<AsistenciaRechazoItem[]>([]);
  const [modalAgregarAbierto, setModalAgregarAbierto] = useState<boolean>(false);

  const [{ hoy }] = useState(obtenerHoyYManana);
  const [rango, setRango] = useState<{ ini: string; fin: string }>(() => ({
    ini: hoy,
    fin: hoy,
  }));
  const [filtroCalificacion, setFiltroCalificacion] = useState<
    "todos" | "calificados" | "pendientes"
  >("todos");
  const [busqueda, setBusqueda] = useState<string>("");
  const [cursoSeleccionadoId, setCursoSeleccionadoId] = useState<number | null>(
    null
  );
  const [cursoSeleccionadoDia, setCursoSeleccionadoDia] = useState<string | null>(
    null
  );
  const [ahora, setAhora] = useState<Date>(() => new Date());

  const sincronizandoRef = useRef<boolean>(false);
  const pendienteResincronizarRef = useRef<boolean>(false);
  const sincronizarColaRef = useRef<(() => Promise<boolean>) | null>(null);
  const rangoRef = useRef<{ ini: string; fin: string }>({ ini: hoy, fin: hoy });
  const sesionesRangoRef = useRef<AsistenciaSesion[] | null>(null);
  const prevAsistenciaCompletaRef = useRef<{
    cursoId: number | null;
    completa: boolean;
  }>({
    cursoId: null,
    completa: false,
  });

  useEffect(() => {
    rangoRef.current = rango;
  }, [rango]);

  useEffect(() => {
    sesionesRangoRef.current = sesionesRango;
  }, [sesionesRango]);

  const cargarEstadoLocal = useCallback(async () => {
    const [ses, col, insc, cal, meta] = await Promise.all([
      obtenerTodasSesiones(),
      obtenerCola(),
      obtenerInscripciones(),
      obtenerCalificaciones(),
      obtenerUltimaDescarga(),
    ]);
    setSesiones(ses);
    setCola(col);
    setInscripciones(insc);
    setCalificaciones(cal);
    setUltimaDescarga(meta);
  }, []);

  const refrescarSesionesRangoActual = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    const rangoActivo = rangoRef.current;
    try {
      const nuevas = await AsistenciaService.obtenerPaquete(
        rangoActivo.ini,
        rangoActivo.fin
      );
      setSesionesRango(nuevas);
    } catch {
      // Si falla la red, se conserva el estado actual o IndexedDB
    }
  }, []);

  /**
   * Sincroniza primero inscripciones pendientes y después la cola de asistencia.
   * Tanto OK como RECHAZADO se quitan de sus colas; los rechazados se muestran al usuario.
   */
  const sincronizarCola = useCallback(
    async (opciones?: { omitirRefrescoRango?: boolean }): Promise<boolean> => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return false;
    if (sincronizandoRef.current) {
      pendienteResincronizarRef.current = true;
      return false;
    }

    const [inscActuales, colaInicial, califInicial] = await Promise.all([
      obtenerInscripciones(),
      obtenerCola(),
      obtenerCalificaciones(),
    ]);
    if (
      inscActuales.length === 0 &&
      colaInicial.length === 0 &&
      califInicial.length === 0
    ) {
      return true;
    }

    sincronizandoRef.current = true;
    setSincronizando(true);
    let debeResincronizar = false;
    try {
      // 1. Enviar inscripciones pendientes
      if (inscActuales.length > 0) {
        const sesionesLocales = await obtenerTodasSesiones();
        const payloadInsc: AsistenciaInscripcion[] = inscActuales.map((i) => ({
          v_IdLocal: i.v_IdLocal,
          i_CveServAgendaDet: i.i_CveServAgendaDet,
          v_Nomina: i.v_Nomina,
          v_Nombre: i.v_Nombre,
          v_CURP: i.v_CURP,
          v_Puesto: i.v_Puesto,
          b_Vigente: i.b_Vigente,
          d_FechaCaptura: i.d_FechaCaptura,
        }));
        const resInsc = await AsistenciaService.inscribirAlumnos(payloadInsc);

        const rechazosInsc: AsistenciaRechazoItem[] = [];
        for (const r of resInsc) {
          if (!r.v_IdLocal) continue;
          if (r.v_Estatus === "OK") {
            await aplicarResultadoInscripcionOK(r.v_IdLocal, r);
          } else {
            const inscLocal = inscActuales.find((i) => i.v_IdLocal === r.v_IdLocal);
            const sesCurso = sesionesLocales.find(
              (s) => s.i_CveServAgendaDet === (r.i_CveServAgendaDet ?? inscLocal?.i_CveServAgendaDet)
            );
            rechazosInsc.push({
              tipo: "inscripcion",
              v_Motivo: r.v_Motivo,
              i_CveServAgendaDet: r.i_CveServAgendaDet ?? inscLocal?.i_CveServAgendaDet,
              v_Nomina: r.v_Nomina ?? inscLocal?.v_Nomina,
              v_Nombre: inscLocal?.v_Nombre ?? r.v_Nombre,
              v_Servicio: sesCurso?.v_Servicio ?? null,
            });
            await aplicarResultadoInscripcionRechazado(r.v_IdLocal);
          }
        }
        if (rechazosInsc.length > 0) {
          setRechazados((prev) => [...prev, ...rechazosInsc]);
        }
      }

      // 2. Re-leer cola ya con IDs reales actualizados y omitir IDs negativos aún pendientes
      const colaActual = await obtenerCola();
      const colaSincronizable = colaActual.filter((r) => r.i_CveAlumnoAgenda > 0);

      if (colaSincronizable.length > 0) {
        const resultados = await AsistenciaService.sincronizarRegistros(
          colaSincronizable
        );

        const clavesRechazadas = new Set<string>();
        const nuevosRechazados: AsistenciaRechazoItem[] = [];
        for (const r of resultados) {
          if (r.v_Estatus === "RECHAZADO") {
            if (r.i_CveAlumnoAgenda != null && r.i_CveAgendaDetalle != null) {
              clavesRechazadas.add(
                claveCola(r.i_CveAlumnoAgenda, r.i_CveAgendaDetalle)
              );
            }
            nuevosRechazados.push({
              tipo: "asistencia",
              v_Motivo: r.v_Motivo,
              i_CveAlumnoAgenda: r.i_CveAlumnoAgenda,
              i_CveAgendaDetalle: r.i_CveAgendaDetalle,
            });
          }
        }

        const registrosOk = colaSincronizable.filter(
          (reg) =>
            !clavesRechazadas.has(
              claveCola(reg.i_CveAlumnoAgenda, reg.i_CveAgendaDetalle)
            )
        );

        // PRIMERO actualizar `sesiones` en IndexedDB y en React con los registros OK antes de borrar de `cola`
        if (registrosOk.length > 0) {
          await aplicarRegistrosOkEnSesiones(registrosOk);
          const mapaOk = new Map<string, AsistenciaRegistro>();
          for (const reg of registrosOk) {
            mapaOk.set(claveCola(reg.i_CveAlumnoAgenda, reg.i_CveAgendaDetalle), reg);
          }
          setSesiones((prev) =>
            prev.map((s) => {
              let modificado = false;
              const inscritos = (s.inscritos ?? []).map((al) => {
                const reg = mapaOk.get(
                  claveCola(al.i_CveAlumnoAgenda, s.i_CveAgendaDetalle)
                );
                if (!reg) return al;
                modificado = true;
                return {
                  ...al,
                  b_Asistio: reg.b_Asistio,
                  d_FechaCaptura: reg.d_FechaCaptura,
                };
              });
              return modificado ? { ...s, inscritos } : s;
            })
          );
        }

        // DESPUÉS borrar de `cola` solo si `d_FechaCaptura` y `b_Asistio` siguen iguales
        await eliminarDeColaSincronizados(colaSincronizable);
        const mapaEnviados = new Map<string, AsistenciaRegistro>();
        for (const env of colaSincronizable) {
          mapaEnviados.set(
            claveCola(env.i_CveAlumnoAgenda, env.i_CveAgendaDetalle),
            env
          );
        }
        setCola((prev) =>
          prev.filter((item) => {
            const env = mapaEnviados.get(
              claveCola(item.i_CveAlumnoAgenda, item.i_CveAgendaDetalle)
            );
            if (!env) return true;
            return !(
              item.d_FechaCaptura === env.d_FechaCaptura &&
              item.b_Asistio === env.b_Asistio
            );
          })
        );

        if (nuevosRechazados.length > 0) {
          setRechazados((prev) => [...prev, ...nuevosRechazados]);
        }
      } else if (inscActuales.length > 0) {
        const [ses, insc] = await Promise.all([
          obtenerTodasSesiones(),
          obtenerInscripciones(),
        ]);
        setSesiones(ses);
        setInscripciones(insc);
      }

      if (inscActuales.length > 0 && colaSincronizable.length > 0) {
        const insc = await obtenerInscripciones();
        setInscripciones(insc);
      }

      // 3. Enviar calificaciones pendientes con id positivo
      const califActuales = await obtenerCalificaciones();
      const califSincronizables = califActuales.filter(
        (c) => c.i_CveAlumnoAgenda > 0
      );

      if (califSincronizables.length > 0) {
        const sesionesLocales = await obtenerTodasSesiones();
        const resultadosCalif = await AsistenciaService.calificarAlumnos(
          califSincronizables
        );

        const idsRechazados = new Set<number>();
        const rechazosCalif: AsistenciaRechazoItem[] = [];

        for (const r of resultadosCalif) {
          if (r.v_Estatus === "RECHAZADO") {
            const idAl = r.i_CveAlumnoAgenda;
            if (idAl != null) {
              idsRechazados.add(idAl);
              await eliminarCalificacion(idAl);
            }
            const calLocal = califSincronizables.find(
              (c) => c.i_CveAlumnoAgenda === idAl
            );
            const sesCurso = sesionesLocales.find(
              (s) =>
                (calLocal &&
                  s.i_CveServAgendaDet === calLocal.i_CveServAgendaDet) ||
                (s.inscritos ?? []).some((al) => al.i_CveAlumnoAgenda === idAl)
            );
            const alLocal = sesCurso?.inscritos.find(
              (al) => al.i_CveAlumnoAgenda === idAl
            );
            rechazosCalif.push({
              tipo: "calificacion",
              v_Motivo: r.v_Motivo,
              i_CveAlumnoAgenda: idAl,
              i_CveServAgendaDet: sesCurso?.i_CveServAgendaDet ?? null,
              v_Nomina: alLocal?.v_Nomina ?? null,
              v_Nombre: alLocal?.v_Nombre ?? null,
              v_Servicio: sesCurso?.v_Servicio ?? null,
            });
          }
        }

        const califOk = califSincronizables.filter(
          (c) => !idsRechazados.has(c.i_CveAlumnoAgenda)
        );

        if (califOk.length > 0) {
          await aplicarCalificacionesOkEnSesiones(califOk);
          const porCurso = new Map<number, Map<number, AsistenciaCalificacion>>();
          for (const c of califOk) {
            let m = porCurso.get(c.i_CveServAgendaDet);
            if (!m) {
              m = new Map<number, AsistenciaCalificacion>();
              porCurso.set(c.i_CveServAgendaDet, m);
            }
            m.set(c.i_CveAlumnoAgenda, c);
          }
          setSesiones((prev) =>
            prev.map((s) => {
              const mapa = porCurso.get(s.i_CveServAgendaDet);
              if (!mapa) return s;
              let modificado = false;
              const inscritos = (s.inscritos ?? []).map((al) => {
                const c = mapa.get(al.i_CveAlumnoAgenda);
                if (!c) return al;
                modificado = true;
                const mapaEnt = new Map(
                  c.Entregables.map((e) => [
                    e.i_CveAgendaEntregable,
                    e.b_Entregado,
                  ])
                );
                return {
                  ...al,
                  v_EvTeorica: c.v_EvTeorica,
                  v_EvPractica: c.v_EvPractica,
                  v_EvFinal: c.v_EvFinal,
                  entregables: (al.entregables ?? []).map((e) =>
                    mapaEnt.has(e.i_CveAgendaEntregable)
                      ? {
                          ...e,
                          v_Estatus: (mapaEnt.get(e.i_CveAgendaEntregable)
                            ? "ENTREGADO"
                            : "PENDIENTE") as "ENTREGADO" | "PENDIENTE",
                        }
                      : e
                  ),
                };
              });
              return modificado ? { ...s, inscritos } : s;
            })
          );
          await eliminarCalificacionesSincronizadas(califOk);
        }

        const mapaEnviadasCal = new Map<number, AsistenciaCalificacion>();
        for (const c of califSincronizables) {
          mapaEnviadasCal.set(c.i_CveAlumnoAgenda, c);
        }
        setCalificaciones((prev) =>
          prev.filter((item) => {
            if (idsRechazados.has(item.i_CveAlumnoAgenda)) return false;
            const env = mapaEnviadasCal.get(item.i_CveAlumnoAgenda);
            if (!env) return true;
            return item.d_FechaCaptura !== env.d_FechaCaptura;
          })
        );

        if (rechazosCalif.length > 0) {
          setRechazados((prev) => [...prev, ...rechazosCalif]);
        }
      }

      if (
        !opciones?.omitirRefrescoRango &&
        sesionesRangoRef.current !== null &&
        typeof navigator !== "undefined" &&
        navigator.onLine
      ) {
        await refrescarSesionesRangoActual();
      }

      return true;
    } catch {
      // Error de red: las colas se conservan, sin toast repetitivo
      return false;
    } finally {
      sincronizandoRef.current = false;
      setSincronizando(false);
      if (pendienteResincronizarRef.current) {
        pendienteResincronizarRef.current = false;
        debeResincronizar = true;
      }
      if (debeResincronizar && typeof navigator !== "undefined" && navigator.onLine) {
        void sincronizarColaRef.current?.();
      }
    }
  }, [refrescarSesionesRangoActual]);

  useEffect(() => {
    sincronizarColaRef.current = sincronizarCola;
  }, [sincronizarCola]);

  /**
   * Descarga paquete de hoy y mañana y actualiza IndexedDB (sin borrar la cola).
   * Si hay un rango activo en memoria o fuera de hoy..mañana, refresca sesionesRango sin guardar en IndexedDB.
   */
  const descargarPaquete = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    try {
      const { hoy: fHoy, manana: fManana } = obtenerHoyYManana();
      const nuevas = await AsistenciaService.obtenerPaquete(fHoy, fManana);
      await reemplazarSesionesRango(fHoy, fManana, nuevas);

      const rangoActivo = rangoRef.current;
      if (
        sesionesRangoRef.current !== null ||
        rangoActivo.ini < fHoy ||
        rangoActivo.fin > fManana
      ) {
        await refrescarSesionesRangoActual();
      }

      const fechaDesc = fechaLocalSinZona();
      await guardarUltimaDescarga(fechaDesc);
      await cargarEstadoLocal();
    } catch {
      // Error de red: se mantienen los datos locales
    }
  }, [cargarEstadoLocal, refrescarSesionesRangoActual]);

  /**
   * Flujo completo: primero sincronizar la cola, después descargar paquete.
   */
  const sincronizarYDescargar = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    await sincronizarCola({ omitirRefrescoRango: true });
    await descargarPaquete();
  }, [sincronizarCola, descargarPaquete]);

  // Carga inicial desde IndexedDB + sincronización/descarga si hay red
  useEffect(() => {
    let montado = true;
    (async () => {
      await cargarEstadoLocal();
      if (montado) setCargandoInicial(false);
      if (typeof navigator !== "undefined" && navigator.onLine) {
        await sincronizarYDescargar();
      }
    })();
    return () => {
      montado = false;
    };
  }, [cargarEstadoLocal, sincronizarYDescargar]);

  // Sincronizar y descargar al recuperar conexión (transición offline -> online)
  const prevOnlineRef = useRef<boolean>(online);
  useEffect(() => {
    if (!prevOnlineRef.current && online) {
      sincronizarYDescargar();
    }
    prevOnlineRef.current = online;
  }, [online, sincronizarYDescargar]);

  // Auto-sincronización cada 60 s si hay conexión y pendientes
  useEffect(() => {
    const interval = setInterval(() => {
      if (
        online &&
        (cola.length > 0 || inscripciones.length > 0 || calificaciones.length > 0)
      ) {
        sincronizarCola();
      }
    }, 60_000);
    return () => clearInterval(interval);
  }, [online, cola.length, inscripciones.length, calificaciones.length, sincronizarCola]);

  // Actualizar reloj local cada 30 s para transiciones de habilitación
  useEffect(() => {
    const timer = setInterval(() => setAhora(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const filtrarCursosPorTexto = useCallback(
    (lista: CursoAsistenciaDia[]) => {
      const q = busqueda.trim().toLowerCase();
      if (!q) return lista;
      return lista.filter((c) => {
        const texto = [
          c.v_Servicio,
          c.v_Empresa,
          c.v_Planta,
          c.v_Area,
          ...c.sesiones.flatMap((s) => [s.v_Titular, s.v_Apoyo]),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return texto.includes(q);
      });
    },
    [busqueda]
  );

  const filtrarCursosPorCalificacion = useCallback(
    (lista: CursoAsistenciaDia[]) => {
      if (filtroCalificacion === "todos") return lista;
      return lista.filter((c) => {
        const est = estadoCalificacionCurso(c, calificaciones, ahora);
        if (filtroCalificacion === "calificados") return est === "calificado";
        return est === "pendiente";
      });
    },
    [filtroCalificacion, calificaciones, ahora]
  );

  const sesionesVisibles = useMemo(() => {
    const base = online && sesionesRango !== null ? sesionesRango : sesiones;
    if (inscripciones.length === 0) return base;
    const porCurso = new Map<number, AsistenciaInscripcionLocal[]>();
    for (const insc of inscripciones) {
      const arr = porCurso.get(insc.i_CveServAgendaDet) ?? [];
      arr.push(insc);
      porCurso.set(insc.i_CveServAgendaDet, arr);
    }
    return base.map((s) => {
      const pendientes = porCurso.get(s.i_CveServAgendaDet);
      if (!pendientes || pendientes.length === 0) return s;
      const existentes = s.inscritos ?? [];
      const faltantes = pendientes
        .filter((p) => {
          const nom = (p.v_Nomina ?? "").trim().toUpperCase();
          return !existentes.some(
            (al) =>
              al.i_CveAlumnoAgenda === p.i_CveAlumnoAgendaTemp ||
              (p.v_IdLocal && al.v_IdLocal === p.v_IdLocal) ||
              (nom && (al.v_Nomina ?? "").trim().toUpperCase() === nom)
          );
        })
        .map((p) => ({
          i_CveAlumnoAgenda: p.i_CveAlumnoAgendaTemp,
          v_Nomina: p.v_Nomina,
          v_Nombre: p.v_Nombre,
          v_Puesto: p.v_Puesto,
          b_Asistio: null,
          d_FechaCaptura: null,
          v_IdLocal: p.v_IdLocal,
          b_PendienteInscripcion: true,
        }));
      if (faltantes.length === 0) return s;
      return { ...s, inscritos: [...existentes, ...faltantes] };
    });
  }, [online, sesionesRango, sesiones, inscripciones]);

  // Cursos agrupados por día dentro del rango (día más reciente arriba, sin filtros de select/texto)
  const cursosPorDiaBase = useMemo(() => {
    const diasUnicos = Array.from(
      new Set(
        sesionesVisibles
          .map((s) => (s.d_FechaHoraInicio || "").slice(0, 10))
          .filter((d) => d >= rango.ini && d <= rango.fin)
      )
    ).sort((a, b) => b.localeCompare(a));

    return diasUnicos.map((dia) => ({
      dia,
      cursos: agruparCursosPorDia(sesionesVisibles, dia, cola, ahora),
    }));
  }, [rango, sesionesVisibles, cola, ahora]);

  // Cards filtradas por calificación y texto, agrupadas por día
  const cursosPorDiaRango = useMemo(() => {
    return cursosPorDiaBase
      .map((grupo) => ({
        dia: grupo.dia,
        cursos: filtrarCursosPorTexto(
          filtrarCursosPorCalificacion(grupo.cursos)
        ),
      }))
      .filter((grupo) => grupo.cursos.length > 0);
  }, [cursosPorDiaBase, filtrarCursosPorCalificacion, filtrarCursosPorTexto]);

  const cursoActivo: CursoAsistenciaDia | null = useMemo(() => {
    if (cursoSeleccionadoId === null) return null;
    if (cursoSeleccionadoDia) {
      const grupo = cursosPorDiaBase.find(
        (g) => g.dia === cursoSeleccionadoDia
      );
      const match = grupo?.cursos.find(
        (c) => c.i_CveServAgendaDet === cursoSeleccionadoId
      );
      if (match) return match;
    }
    for (const g of cursosPorDiaBase) {
      const match = g.cursos.find(
        (c) => c.i_CveServAgendaDet === cursoSeleccionadoId
      );
      if (match) return match;
    }
    return null;
  }, [cursoSeleccionadoId, cursoSeleccionadoDia, cursosPorDiaBase]);

  // Botón "atrás" del navegador o teléfono regresa a la vista de cards
  useEffect(() => {
    const handlePopState = () => {
      setCursoSeleccionadoId(null);
      setCursoSeleccionadoDia(null);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const preguntarCerrarLista = useCallback(
    () =>
      confirmModal({
        title: "Cerrar lista de asistencia",
        message:
          "Ya se tomó la asistencia de todos los alumnos. ¿Deseas cerrar la lista y pasar a calificar?",
        confirmText: "Cerrar lista y calificar",
        cancelText: "Seguir en asistencia",
        variant: "primary",
        onConfirm: () => {
          setVistaCurso("calificacion");
        },
      }),
    [confirmModal]
  );

  // Detectar cuando se completa la asistencia estando en la pestaña Asistencia
  useEffect(() => {
    const cursoId = cursoActivo?.i_CveServAgendaDet ?? null;
    const completaAhora = cursoActivo
      ? asistenciaCompletaCurso(cursoActivo, cola)
      : false;
    const prev = prevAsistenciaCompletaRef.current;
    prevAsistenciaCompletaRef.current = { cursoId, completa: completaAhora };

    if (
      cursoActivo &&
      prev.cursoId === cursoId &&
      !prev.completa &&
      completaAhora &&
      vistaCurso === "asistencia"
    ) {
      preguntarCerrarLista();
    }
  }, [cursoActivo, cola, vistaCurso, preguntarCerrarLista]);

  const handleSeleccionarCurso = useCallback(
    (curso: CursoAsistenciaDia, dia?: string) => {
      window.history.pushState(
        { asistenciaCursoId: curso.i_CveServAgendaDet },
        ""
      );
      const completa = asistenciaCompletaCurso(curso, cola);
      prevAsistenciaCompletaRef.current = {
        cursoId: curso.i_CveServAgendaDet,
        completa,
      };
      setCursoSeleccionadoId(curso.i_CveServAgendaDet);
      setCursoSeleccionadoDia(dia ?? null);

      const puede = puedeCalificar(curso, cola, calificaciones);
      setVistaCurso(puede ? "calificacion" : "asistencia");
    },
    [cola, calificaciones]
  );

  const handleSeleccionarTabCalificacion = useCallback(() => {
    setVistaCurso("calificacion");
  }, []);

  const handleVolverACursos = useCallback(() => {
    if (window.history.state?.asistenciaCursoId) {
      window.history.back();
    } else {
      setCursoSeleccionadoId(null);
      setCursoSeleccionadoDia(null);
    }
  }, []);

  const handleSeleccionarRango = async (ini: string, fin: string) => {
    setRango({ ini, fin });
    if (!online || (typeof navigator !== "undefined" && !navigator.onLine)) {
      setSesionesRango(null);
      toast.info("Sin conexión: se muestra lo descargado en el dispositivo");
      return;
    }
    try {
      const nuevas = await AsistenciaService.obtenerPaquete(ini, fin);
      setSesionesRango(nuevas);
    } catch {
      setSesionesRango(null);
      toast.info(
        "No se pudo consultar el rango; se muestra lo descargado en el dispositivo."
      );
    }
  };

  const handleLimpiarRango = () => {
    setRango({ ini: hoy, fin: hoy });
    setSesionesRango(null);
  };

  const esHoyHoy = rango.ini === hoy && rango.fin === hoy;
  const esUnSoloDia = rango.ini === rango.fin;
  const textoBotonFecha = esHoyHoy
    ? "Hoy"
    : esUnSoloDia
    ? formatearFechaTexto(rango.ini)
    : `${formatearFechaTexto(rango.ini).replace(/\/\d{4}$/, "")} – ${formatearFechaTexto(
        rango.fin
      ).replace(/\/\d{4}$/, "")}`;

  const mensajeVacio =
    !online && cursosPorDiaBase.length === 0
      ? "Sin conexión: solo están disponibles las capacitaciones descargadas en el dispositivo"
      : filtroCalificacion === "calificados"
      ? "No hay cursos calificados en estas fechas"
      : filtroCalificacion === "pendientes"
      ? "No hay cursos pendientes de calificar en estas fechas"
      : "No hay capacitaciones en estas fechas";

  const handleGuardarCalificacionesLocal = async (
    nuevas: AsistenciaCalificacion[]
  ) => {
    if (nuevas.length === 0) return;
    setCalificaciones((prev) => {
      const mapa = new Map<number, AsistenciaCalificacion>();
      for (const c of prev) mapa.set(c.i_CveAlumnoAgenda, c);
      for (const c of nuevas) mapa.set(c.i_CveAlumnoAgenda, c);
      return Array.from(mapa.values());
    });
    await guardarCalificaciones(nuevas);
    toast.success("Calificaciones guardadas en el dispositivo");
    if (online) {
      sincronizarCola();
    }
  };

  const combinarRegistrosEnCola = (
    prev: AsistenciaRegistro[],
    nuevos: AsistenciaRegistro[]
  ): AsistenciaRegistro[] => {
    const mapa = new Map<string, AsistenciaRegistro>();
    for (const r of prev) {
      mapa.set(claveCola(r.i_CveAlumnoAgenda, r.i_CveAgendaDetalle), r);
    }
    for (const r of nuevos) {
      mapa.set(claveCola(r.i_CveAlumnoAgenda, r.i_CveAgendaDetalle), r);
    }
    return Array.from(mapa.values());
  };

  const handleMarcarAlumno = async (
    i_CveAgendaDetalle: number,
    i_CveAlumnoAgenda: number,
    b_Asistio: boolean
  ) => {
    const registro: AsistenciaRegistro = {
      i_CveAlumnoAgenda,
      i_CveAgendaDetalle,
      b_Asistio,
      d_FechaCaptura: fechaLocalSinZona(),
    };
    setCola((prev) => combinarRegistrosEnCola(prev, [registro]));
    await guardarEnCola(registro);

    if (online) {
      sincronizarCola();
    }
  };

  const handleMarcarVarios = async (
    i_CveAgendaDetalle: number,
    alumnosIds: number[],
    b_Asistio: boolean
  ) => {
    if (alumnosIds.length === 0) return;
    const fecha = fechaLocalSinZona();
    const registros: AsistenciaRegistro[] = alumnosIds.map((id) => ({
      i_CveAlumnoAgenda: id,
      i_CveAgendaDetalle,
      b_Asistio,
      d_FechaCaptura: fecha,
    }));
    setCola((prev) => combinarRegistrosEnCola(prev, registros));
    await guardarVariosEnCola(registros);

    if (online) {
      sincronizarCola();
    }
  };

  const totalPendientesSync =
    cola.length + inscripciones.length + calificaciones.length;
  const puedeAgregarAlumno =
    cursoActivo !== null &&
    cursoActivo.sesionEnPuerta.i_NumSesion === 1 &&
    cursoActivo.estadoEnPuerta !== "CERRADA";

  return (
    <AppLayout>
      {/* Breadcrumb solo en vista de detalle */}
      {cursoActivo && (
        <div
          style={{
            fontSize: "12px",
            color: "#7a96b0",
            display: "flex",
            alignItems: "center",
            gap: "6px",
            marginBottom: "14px",
            minWidth: 0,
          }}
        >
          <button
            type="button"
            onClick={handleVolverACursos}
            style={{
              color: "#7a96b0",
              textDecoration: "none",
              background: "none",
              border: "none",
              padding: 0,
              fontSize: "12px",
              cursor: "pointer",
              flexShrink: 0,
            }}
            className="hover:text-slate-900 transition-colors"
          >
            Asistencia
          </button>
          <ChevronRight size={13} style={{ color: "#b5cfe8", flexShrink: 0 }} />
          <span
            style={{
              color: "#1e293b",
              fontWeight: 500,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
              minWidth: 0,
            }}
            title={cursoActivo.v_Servicio}
          >
            {cursoActivo.v_Servicio}
          </span>
        </div>
      )}

      {/* Encabezado del módulo */}
      <div className="page-header" style={{ marginBottom: "14px" }}>
        <div>
          <h1 className="page-title">
            <i
              className="bi bi-clipboard-check"
              style={{ color: "#2B8FCC" }}
            />
            Asistencia
          </h1>
          <p className="subtext">
            Toma de asistencia por sesión. Funciona sin internet y se sincroniza
            al volver la conexión.
          </p>
        </div>
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "14px",
        }}
      >
        {/* Barra de estado del módulo */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
            flexWrap: "wrap",
            backgroundColor: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: "10px",
            padding: "8px 12px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              flexWrap: "wrap",
              fontSize: "12px",
              color: "#64748b",
            }}
          >
            <span
              className="asistencia-status-network-chip"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                padding: "3px 10px",
                borderRadius: "999px",
                fontSize: "11px",
                fontWeight: 600,
                backgroundColor: online ? "#dcfce7" : "#fee2e2",
                color: online ? "#15803d" : "#b91c1c",
              }}
            >
              <i className={`bi ${online ? "bi-wifi" : "bi-wifi-off"}`} />
              {online ? "En línea" : "Sin conexión"}
            </span>

            <span>
              <i
                className="bi bi-clock-history"
                style={{ marginRight: "4px" }}
              />
              {formatearActualizado(ultimaDescarga)}
            </span>

            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                padding: "3px 9px",
                borderRadius: "999px",
                fontSize: "11px",
                fontWeight: 600,
                backgroundColor: totalPendientesSync > 0 ? "#fef3c7" : "#f1f5f9",
                color: totalPendientesSync > 0 ? "#b45309" : "#64748b",
              }}
            >
              <i
                className={`bi ${totalPendientesSync > 0 ? "bi-cloud-arrow-up" : "bi-check2-circle"
                  }`}
              />
              {totalPendientesSync}{" "}
              {totalPendientesSync === 1 ? "pendiente" : "pendientes"}
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            {puedeAgregarAlumno && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setModalAgregarAbierto(true)}
              >
                <UserPlus size={14} />
                Agregar alumno
              </button>
            )}

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={sincronizarYDescargar}
              disabled={!online || sincronizando}
            >
              <i
                className={`bi ${sincronizando ? "bi-arrow-repeat" : "bi-arrow-clockwise"
                  }`}
                style={
                  sincronizando
                    ? {
                      display: "inline-block",
                      animation: "spin 1s linear infinite",
                    }
                    : undefined
                }
              />
              {sincronizando ? "Sincronizando..." : "Sincronizar"}
            </button>
          </div>
        </div>

        <BannerRechazados
          rechazados={rechazados}
          sesiones={sesiones}
          onCerrar={() => setRechazados([])}
        />

        {cursoActivo ? (
          <DetalleSesionView
            curso={cursoActivo}
            cola={cola}
            calificacionesPendientes={calificaciones}
            ahora={ahora}
            vistaCurso={vistaCurso}
            onCambiarVistaCurso={setVistaCurso}
            onSeleccionarTabCalificacion={handleSeleccionarTabCalificacion}
            onMarcarAlumno={handleMarcarAlumno}
            onMarcarVarios={handleMarcarVarios}
            onGuardarCalificaciones={handleGuardarCalificacionesLocal}
          />
        ) : (
          <>
            {/* Rango de fechas + Select de calificación + Buscador */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "10px",
              }}
            >
              <div className="asistencia-filtros-fila">
                <DateRangePickerPopover
                  enPortal
                  formatoCorto
                  fechaInicio={rango.ini}
                  fechaFin={rango.fin}
                  labelOverride={textoBotonFecha}
                  onChangeRange={handleSeleccionarRango}
                  onLimpiar={esHoyHoy ? undefined : handleLimpiarRango}
                  style={{ height: "40px", flexShrink: 0 }}
                />

                <select
                  className="asistencia-filtro-calificacion"
                  value={filtroCalificacion}
                  onChange={(e) =>
                    setFiltroCalificacion(
                      e.target.value as "todos" | "calificados" | "pendientes"
                    )
                  }
                  aria-label="Filtrar por estado de calificación"
                >
                  <option value="todos">Todos</option>
                  <option value="calificados">Calificados</option>
                  <option value="pendientes">Pendientes de calificar</option>
                </select>
              </div>

              <div style={{ position: "relative" }}>
                <i
                  className="bi bi-search"
                  style={{
                    position: "absolute",
                    left: "14px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    color: "#94a3b8",
                    fontSize: "14px",
                  }}
                />
                <input
                  type="text"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Buscar curso, empresa, planta o instructor..."
                  style={{
                    width: "100%",
                    height: "42px",
                    padding: "0 14px 0 38px",
                    borderRadius: "10px",
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#ffffff",
                    fontSize: "14px",
                  }}
                />
              </div>
            </div>

            {/* Listado de cards (1 columna móvil, grid en pantallas grandes) */}
            {cargandoInicial ? (
              <div
                style={{
                  backgroundColor: "#ffffff",
                  border: "1px solid #e2e8f0",
                  borderRadius: "14px",
                  padding: "32px 16px",
                  textAlign: "center",
                  color: "#64748b",
                  fontSize: "13px",
                }}
              >
                Cargando capacitaciones...
              </div>
            ) : cursosPorDiaRango.length === 0 ? (
              <div
                style={{
                  backgroundColor: "#ffffff",
                  border: "1px solid #e2e8f0",
                  borderRadius: "14px",
                  padding: "40px 16px",
                  textAlign: "center",
                  color: "#64748b",
                  fontSize: "14px",
                }}
              >
                <i
                  className="bi bi-calendar-x"
                  style={{
                    fontSize: "32px",
                    display: "block",
                    marginBottom: "8px",
                    color: "#94a3b8",
                  }}
                />
                {mensajeVacio}
              </div>
            ) : esUnSoloDia ? (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns:
                    "repeat(auto-fill, minmax(min(100%, 340px), 1fr))",
                  gap: "12px",
                }}
              >
                {cursosPorDiaRango[0].cursos.map((curso) => (
                  <CursoAsistenciaCard
                    key={curso.i_CveServAgendaDet}
                    curso={curso}
                    cola={cola}
                    calificacionesPendientes={calificaciones}
                    ahora={ahora}
                    onSelect={(c) =>
                      handleSeleccionarCurso(c, cursosPorDiaRango[0].dia)
                    }
                  />
                ))}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
                {cursosPorDiaRango.map((grupo) => (
                  <div
                    key={grupo.dia}
                    style={{ display: "flex", flexDirection: "column", gap: "10px" }}
                  >
                    <div
                      style={{
                        position: "sticky",
                        top: 0,
                        zIndex: 4,
                        backgroundColor: "#f1f5f9",
                        fontSize: "12px",
                        fontWeight: 700,
                        color: "#334155",
                        padding: "6px 8px",
                        borderRadius: "6px",
                      }}
                    >
                      {formatearFechaVisible(grupo.dia)}
                    </div>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns:
                          "repeat(auto-fill, minmax(min(100%, 340px), 1fr))",
                        gap: "12px",
                      }}
                    >
                      {grupo.cursos.map((curso) => (
                        <CursoAsistenciaCard
                          key={`${grupo.dia}-${curso.i_CveServAgendaDet}`}
                          curso={curso}
                          cola={cola}
                          calificacionesPendientes={calificaciones}
                          ahora={ahora}
                          onSelect={(c) => handleSeleccionarCurso(c, grupo.dia)}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
        {cursoActivo && (
          <ModalAgregarAlumnoCurso
            abierto={modalAgregarAbierto}
            curso={cursoActivo}
            online={online}
            onCerrar={() => setModalAgregarAbierto(false)}
            onInscripcionExitosa={cargarEstadoLocal}
          />
        )}
      </div>
    </AppLayout>
  );
}
