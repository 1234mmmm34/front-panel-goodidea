"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, UserPlus } from "lucide-react";
import { useNetwork } from "@/context/NetworkContext";
import { AppLayout } from "@/components/layout/AppLayout";
import { BannerRechazados } from "@/components/asistencia/BannerRechazados";
import { CursoAsistenciaCard } from "@/components/asistencia/CursoAsistenciaCard";
import { DetalleSesionView } from "@/components/asistencia/DetalleSesionView";
import { ModalAgregarAlumnoCurso } from "@/components/asistencia/ModalAgregarAlumnoCurso";
import {
  aplicarRegistrosOkEnSesiones,
  aplicarResultadoInscripcionOK,
  aplicarResultadoInscripcionRechazado,
  claveCola,
  eliminarDeColaSincronizados,
  guardarEnCola,
  guardarUltimaDescarga,
  guardarVariosEnCola,
  obtenerCola,
  obtenerInscripciones,
  obtenerTodasSesiones,
  obtenerUltimaDescarga,
  reemplazarSesionesRango,
} from "@/lib/asistencia-db";
import {
  agruparCursosPorDia,
  formatearActualizado,
} from "@/lib/asistencia-utils";
import {
  AsistenciaService,
  fechaLocalSinZona,
  fechaLocalYYYYMMDD,
} from "@/services/asistencia.service";
import type {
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
  const [sesiones, setSesiones] = useState<AsistenciaSesion[]>([]);
  const [cola, setCola] = useState<AsistenciaRegistro[]>([]);
  const [inscripciones, setInscripciones] = useState<AsistenciaInscripcionLocal[]>([]);
  const [ultimaDescarga, setUltimaDescarga] = useState<string | null>(null);
  const [cargandoInicial, setCargandoInicial] = useState<boolean>(true);
  const [sincronizando, setSincronizando] = useState<boolean>(false);
  const [rechazados, setRechazados] = useState<AsistenciaRechazoItem[]>([]);
  const [modalAgregarAbierto, setModalAgregarAbierto] = useState<boolean>(false);

  const [{ hoy, manana }] = useState(obtenerHoyYManana);
  const [diaSeleccionado, setDiaSeleccionado] = useState<string>(hoy);
  const [busqueda, setBusqueda] = useState<string>("");
  const [cursoSeleccionadoId, setCursoSeleccionadoId] = useState<number | null>(
    null
  );
  const [ahora, setAhora] = useState<Date>(() => new Date());

  const sincronizandoRef = useRef<boolean>(false);
  const pendienteResincronizarRef = useRef<boolean>(false);
  const sincronizarColaRef = useRef<(() => Promise<boolean>) | null>(null);

  const cargarEstadoLocal = useCallback(async () => {
    const [ses, col, insc, meta] = await Promise.all([
      obtenerTodasSesiones(),
      obtenerCola(),
      obtenerInscripciones(),
      obtenerUltimaDescarga(),
    ]);
    setSesiones(ses);
    setCola(col);
    setInscripciones(insc);
    setUltimaDescarga(meta);
  }, []);

  /**
   * Sincroniza primero inscripciones pendientes y después la cola de asistencia.
   * Tanto OK como RECHAZADO se quitan de sus colas; los rechazados se muestran al usuario.
   */
  const sincronizarCola = useCallback(async (): Promise<boolean> => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return false;
    if (sincronizandoRef.current) {
      pendienteResincronizarRef.current = true;
      return false;
    }

    const [inscActuales, colaInicial] = await Promise.all([
      obtenerInscripciones(),
      obtenerCola(),
    ]);
    if (inscActuales.length === 0 && colaInicial.length === 0) return true;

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
  }, []);

  useEffect(() => {
    sincronizarColaRef.current = sincronizarCola;
  }, [sincronizarCola]);

  /**
   * Descarga paquete de hoy y mañana y actualiza IndexedDB (sin borrar la cola).
   */
  const descargarPaquete = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    try {
      const { hoy: fHoy, manana: fManana } = obtenerHoyYManana();
      const nuevas = await AsistenciaService.obtenerPaquete(fHoy, fManana);
      await reemplazarSesionesRango(fHoy, fManana, nuevas);
      const fechaDesc = fechaLocalSinZona();
      await guardarUltimaDescarga(fechaDesc);
      await cargarEstadoLocal();
    } catch {
      // Error de red: se mantienen los datos locales
    }
  }, [cargarEstadoLocal]);

  /**
   * Flujo completo: primero sincronizar la cola, después descargar paquete.
   */
  const sincronizarYDescargar = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    await sincronizarCola();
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
      if (online && (cola.length > 0 || inscripciones.length > 0)) {
        sincronizarCola();
      }
    }, 60_000);
    return () => clearInterval(interval);
  }, [online, cola.length, inscripciones.length, sincronizarCola]);

  // Actualizar reloj local cada 30 s para transiciones de habilitación
  useEffect(() => {
    const timer = setInterval(() => setAhora(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Días disponibles en los datos descargados (Hoy / Mañana)
  const diasDisponibles = useMemo(() => {
    const setDias = new Set(
      sesiones.map((s) => (s.d_FechaHoraInicio || "").slice(0, 10))
    );
    const opciones: { iso: string; label: string }[] = [];
    if (setDias.has(hoy) || diaSeleccionado === hoy) {
      opciones.push({ iso: hoy, label: "Hoy" });
    }
    if (setDias.has(manana)) {
      opciones.push({ iso: manana, label: "Mañana" });
    }
    return opciones;
  }, [sesiones, hoy, manana, diaSeleccionado]);

  // Cards agrupadas por curso para el día seleccionado
  const cursosDelDia = useMemo(
    () => agruparCursosPorDia(sesiones, diaSeleccionado, cola, ahora),
    [sesiones, diaSeleccionado, cola, ahora]
  );

  // Filtro de búsqueda local (curso, empresa, planta, instructor)
  const cursosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return cursosDelDia;
    return cursosDelDia.filter((c) => {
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
  }, [cursosDelDia, busqueda]);

  const cursoActivo: CursoAsistenciaDia | null = useMemo(() => {
    if (cursoSeleccionadoId === null) return null;
    return (
      cursosDelDia.find((c) => c.i_CveServAgendaDet === cursoSeleccionadoId) ||
      null
    );
  }, [cursosDelDia, cursoSeleccionadoId]);

  // Botón "atrás" del navegador o teléfono regresa a la vista de cards
  useEffect(() => {
    const handlePopState = () => {
      setCursoSeleccionadoId(null);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const handleSeleccionarCurso = useCallback((curso: CursoAsistenciaDia) => {
    window.history.pushState(
      { asistenciaCursoId: curso.i_CveServAgendaDet },
      ""
    );
    setCursoSeleccionadoId(curso.i_CveServAgendaDet);
  }, []);

  const handleVolverACursos = useCallback(() => {
    if (window.history.state?.asistenciaCursoId) {
      window.history.back();
    } else {
      setCursoSeleccionadoId(null);
    }
  }, []);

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

  const totalPendientesSync = cola.length + inscripciones.length;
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
            ahora={ahora}
            onMarcarAlumno={handleMarcarAlumno}
            onMarcarVarios={handleMarcarVarios}
          />
        ) : (
          <>
            {/* Selector de día + Buscador */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "10px",
              }}
            >
              {diasDisponibles.length > 0 && (
                <div style={{ display: "flex", gap: "8px" }}>
                  {diasDisponibles.map((d) => {
                    const activo = d.iso === diaSeleccionado;
                    return (
                      <button
                        key={d.iso}
                        type="button"
                        onClick={() => setDiaSeleccionado(d.iso)}
                        style={{
                          padding: "8px 16px",
                          borderRadius: "999px",
                          border: activo
                            ? "1.5px solid #2B8FCC"
                            : "1px solid #cbd5e1",
                          backgroundColor: activo ? "#2B8FCC" : "#ffffff",
                          color: activo ? "#ffffff" : "#475569",
                          fontSize: "13px",
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              )}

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
            ) : cursosFiltrados.length === 0 ? (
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
                No hay capacitaciones para este día
              </div>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns:
                    "repeat(auto-fill, minmax(min(100%, 340px), 1fr))",
                  gap: "12px",
                }}
              >
                {cursosFiltrados.map((curso) => (
                  <CursoAsistenciaCard
                    key={curso.i_CveServAgendaDet}
                    curso={curso}
                    onSelect={handleSeleccionarCurso}
                  />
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
