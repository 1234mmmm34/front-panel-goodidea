"use client";

import React, { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import { AlertCircle, Search, UserPlus, X } from "lucide-react";
import { useToast } from "@/context/ToastContext";
import { ModalNuevoAlumno } from "@/components/personal/ModalNuevoAlumno";
import { AlumnosCatalogoService } from "@/services/alumnosCatalogo.service";
import { AsistenciaService, fechaLocalSinZona } from "@/services/asistencia.service";
import {
  agregarAlumnoASesionesCurso,
  guardarInscripcionOffline,
} from "@/lib/asistencia-db";
import type { AlumnoCatalogo, AlumnoPostDto } from "@/types/alumnosCatalogo";
import type {
  AsistenciaInscripcion,
  AsistenciaInscripcionLocal,
  CursoAsistenciaDia,
} from "@/types/asistencia";

interface Props {
  abierto: boolean;
  curso: CursoAsistenciaDia;
  online: boolean;
  onCerrar: () => void;
  onInscripcionExitosa: () => Promise<void> | void;
}

function esErrorDeRed(err: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  if (axios.isAxiosError(err)) {
    return !err.response;
  }
  return false;
}

function generarIdLocal(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `loc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function generarIdTemporal(): number {
  return -Date.now();
}

const suscribirVacio = () => () => {};

export const ModalAgregarAlumnoCurso: React.FC<Props> = ({
  abierto,
  curso,
  online,
  onCerrar,
  onInscripcionExitosa,
}) => {
  const { toast, confirmModal } = useToast();
  const mounted = useSyncExternalStore(
    suscribirVacio,
    () => true,
    () => false
  );

  const [busqueda, setBusqueda] = useState("");
  const [resultados, setResultados] = useState<AlumnoCatalogo[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [yaBusco, setYaBusco] = useState(false);
  const [inscribiendo, setInscribiendo] = useState(false);
  const [errorModal, setErrorModal] = useState<string | null>(null);
  const [modalNuevoAbierto, setModalNuevoAbierto] = useState(false);
  const [modoOfflineForzado, setModoOfflineForzado] = useState(false);

  const handleCerrar = () => {
    setBusqueda("");
    setResultados([]);
    setBuscando(false);
    setYaBusco(false);
    setInscribiendo(false);
    setErrorModal(null);
    setModalNuevoAbierto(false);
    setModoOfflineForzado(false);
    onCerrar();
  };

  const nominasLocales = useMemo(() => {
    const set = new Set<string>();
    for (const s of curso.sesiones) {
      for (const al of s.inscritos ?? []) {
        const nom = (al.v_Nomina ?? "").trim().toUpperCase();
        if (nom) set.add(nom);
      }
    }
    return set;
  }, [curso.sesiones]);

  const idEmpresa = curso.sesionEnPuerta.i_CveEmpresa;
  const cupo = curso.sesionEnPuerta.i_NumAlumnos;
  const totalInscritos = curso.sesionEnPuerta.inscritos?.length ?? 0;

  // Búsqueda con debounce de 300 ms (≥ 3 caracteres o numérico)
  useEffect(() => {
    if (!abierto || !online || modoOfflineForzado) return;

    const q = busqueda.trim();
    const esNumerico = /^\d+$/.test(q);
    if (q.length < 3 && !(q.length > 0 && esNumerico)) {
      return;
    }

    let cancelado = false;
    const timer = setTimeout(async () => {
      setBuscando(true);
      setErrorModal(null);
      try {
        const resp = await AlumnosCatalogoService.getAlumnosCatalogo(idEmpresa, {
          searchTerm: q,
          pagina: 1,
          tamano: 10,
        });
        if (!cancelado) {
          setResultados(resp.datos ?? []);
          setYaBusco(true);
        }
      } catch (err) {
        if (!cancelado) {
          if (esErrorDeRed(err)) {
            setModoOfflineForzado(true);
          } else {
            setErrorModal("No se pudo consultar el catálogo de alumnos.");
          }
        }
      } finally {
        if (!cancelado) setBuscando(false);
      }
    }, 300);

    return () => {
      cancelado = true;
      clearTimeout(timer);
    };
  }, [abierto, online, modoOfflineForzado, busqueda, idEmpresa]);

  const confirmarCupo = (): Promise<boolean> => {
    if (cupo == null || totalInscritos < cupo) {
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      confirmModal({
        title: "Cupo lleno",
        message: `El curso ya tiene ${totalInscritos} de ${cupo} inscritos. ¿Inscribir de todos modos?`,
        confirmText: "Inscribir de todos modos",
        cancelText: "Cancelar",
        variant: "warning",
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false),
      });
    });
  };

  const guardarOffline = async (
    datos: Pick<
      AsistenciaInscripcion,
      "v_Nomina" | "v_Nombre" | "v_CURP" | "v_Puesto" | "b_Vigente"
    >
  ) => {
    const inscripcionLocal: AsistenciaInscripcionLocal = {
      v_IdLocal: generarIdLocal(),
      i_CveServAgendaDet: curso.i_CveServAgendaDet,
      v_Nomina: datos.v_Nomina,
      v_Nombre: datos.v_Nombre,
      v_CURP: datos.v_CURP,
      v_Puesto: datos.v_Puesto,
      b_Vigente: datos.b_Vigente,
      d_FechaCaptura: fechaLocalSinZona(),
      i_CveAlumnoAgendaTemp: generarIdTemporal(),
    };
    await guardarInscripcionOffline(inscripcionLocal);
    await onInscripcionExitosa();
  };

  const inscribirEnLinea = async (
    datos: Pick<
      AsistenciaInscripcion,
      "v_Nomina" | "v_Nombre" | "v_CURP" | "v_Puesto" | "b_Vigente"
    >,
    fallbackVisual?: { v_Nombre: string | null; v_Puesto: string | null }
  ) => {
    const nomClean = datos.v_Nomina.trim().toUpperCase();
    if (nominasLocales.has(nomClean)) {
      setErrorModal("El alumno ya está en la lista.");
      return;
    }

    const continuar = await confirmarCupo();
    if (!continuar) return;

    const payload: AsistenciaInscripcion = {
      v_IdLocal: generarIdLocal(),
      i_CveServAgendaDet: curso.i_CveServAgendaDet,
      v_Nomina: datos.v_Nomina.trim(),
      v_Nombre: datos.v_Nombre,
      v_CURP: datos.v_CURP,
      v_Puesto: datos.v_Puesto,
      b_Vigente: datos.b_Vigente,
      d_FechaCaptura: fechaLocalSinZona(),
    };

    setInscribiendo(true);
    setErrorModal(null);
    try {
      const resultadosResp = await AsistenciaService.inscribirAlumnos([payload]);
      const res = resultadosResp[0];

      if (!res) {
        setErrorModal("El servidor no devolvió respuesta de inscripción.");
        return;
      }

      if (res.v_Estatus === "OK" && res.i_CveAlumnoAgenda != null) {
        await agregarAlumnoASesionesCurso(curso.i_CveServAgendaDet, {
          i_CveAlumnoAgenda: res.i_CveAlumnoAgenda,
          v_Nomina: res.v_Nomina ?? payload.v_Nomina,
          v_Nombre: res.v_Nombre ?? fallbackVisual?.v_Nombre ?? null,
          v_Puesto: res.v_Puesto ?? fallbackVisual?.v_Puesto ?? null,
          b_Asistio: null,
          d_FechaCaptura: null,
        });
        toast.success("Alumno inscrito");
        await onInscripcionExitosa();
        handleCerrar();
      } else {
        setErrorModal(res.v_Motivo || "No se pudo inscribir al alumno.");
      }
    } catch (err) {
      if (esErrorDeRed(err)) {
        await guardarOffline({
          v_Nomina: payload.v_Nomina,
          v_Nombre: payload.v_Nombre ?? fallbackVisual?.v_Nombre ?? null,
          v_CURP: payload.v_CURP,
          v_Puesto: payload.v_Puesto ?? fallbackVisual?.v_Puesto ?? null,
          b_Vigente: payload.b_Vigente,
        });
        toast.info(
          "Sin conexión: el alumno se inscribirá al sincronizar."
        );
        handleCerrar();
      } else if (axios.isAxiosError(err)) {
        const msg =
          err.response?.data?.error ||
          err.response?.data?.mensaje ||
          err.response?.data?.message ||
          "Error al inscribir al alumno.";
        setErrorModal(msg);
      } else {
        setErrorModal("Error inesperado al inscribir al alumno.");
      }
    } finally {
      setInscribiendo(false);
    }
  };

  const handleCapturarOffline = async (dto: AlumnoPostDto): Promise<boolean> => {
    const nomClean = dto.v_Nomina.trim().toUpperCase();
    if (nominasLocales.has(nomClean)) {
      toast.error("El alumno ya está en la lista.");
      return false;
    }

    const continuar = await confirmarCupo();
    if (!continuar) return false;

    await guardarOffline({
      v_Nomina: dto.v_Nomina,
      v_Nombre: dto.v_Nombre,
      v_CURP: dto.v_CURP,
      v_Puesto: dto.v_Puesto,
      b_Vigente: dto.b_Vigente,
    });
    toast.success("Alumno guardado para inscribir al sincronizar");
    handleCerrar();
    return true;
  };

  const valoresInicialesNuevo = useMemo(() => {
    const q = busqueda.trim();
    if (!q) return null;
    if (/^\d+$/.test(q)) {
      return { v_Nomina: q };
    }
    return { v_Nombre: q.toUpperCase() };
  }, [busqueda]);

  if (!abierto || !mounted) return null;

  // Flujo SIN internet: directamente formulario completo reutilizando ModalNuevoAlumno
  if (!online || modoOfflineForzado) {
    return (
      <ModalNuevoAlumno
        abierto={abierto}
        idEmpresa={idEmpresa}
        avisoSuperior="Sin conexión: el alumno se inscribirá (y se dará de alta en el catálogo si no existe) al sincronizar."
        onCapturarOffline={handleCapturarOffline}
        onCerrar={handleCerrar}
        onGuardadoExitoso={() => {}}
      />
    );
  }

  return (
    <>
      {createPortal(
        <div
          className="modal-overlay"
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(15, 23, 42, 0.6)",
            backdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1100,
            padding: "16px",
          }}
        >
          <div
            className="modal-content no-scrollbar"
            style={{
              maxWidth: "520px",
              width: "100%",
              maxHeight: "90vh",
              backgroundColor: "#ffffff",
              borderRadius: "16px",
              boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.25)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            {/* Header */}
            <div
              style={{
                padding: "18px 24px",
                borderBottom: "1px solid #f1f5f9",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                backgroundColor: "#ffffff",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <div
                  style={{
                    width: "36px",
                    height: "36px",
                    borderRadius: "10px",
                    backgroundColor: "#eff6ff",
                    color: "#2563eb",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <UserPlus size={20} />
                </div>
                <div>
                  <h3
                    style={{
                      fontSize: "16px",
                      fontWeight: 700,
                      color: "#0f172a",
                      margin: 0,
                    }}
                  >
                    Agregar alumno al curso
                  </h3>
                  <p style={{ fontSize: "12px", color: "#64748b", margin: 0 }}>
                    Busca en el catálogo de la empresa para inscribirlo.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="btn-icon"
                onClick={handleCerrar}
                disabled={inscribiendo}
                title="Cerrar"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div
              style={{
                padding: "20px 24px",
                overflowY: "auto",
                display: "flex",
                flexDirection: "column",
                gap: "14px",
              }}
            >
              {errorModal && (
                <div
                  style={{
                    padding: "10px 14px",
                    backgroundColor: "#fef2f2",
                    border: "1px solid #fecaca",
                    borderRadius: "8px",
                    color: "#b91c1c",
                    fontSize: "12px",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                  }}
                >
                  <AlertCircle size={16} style={{ flexShrink: 0 }} />
                  <span>{errorModal}</span>
                </div>
              )}

              <div style={{ position: "relative" }}>
                <Search
                  size={16}
                  style={{
                    position: "absolute",
                    left: "12px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    color: "#94a3b8",
                  }}
                />
                <input
                  type="text"
                  className="form-control"
                  value={busqueda}
                  onChange={(e) => {
                    const val = e.target.value;
                    setBusqueda(val);
                    const q = val.trim();
                    const esNumerico = /^\d+$/.test(q);
                    if (q.length < 3 && !(q.length > 0 && esNumerico)) {
                      setResultados([]);
                      setYaBusco(false);
                      setBuscando(false);
                    }
                  }}
                  placeholder="Nómina o nombre..."
                  autoFocus
                  style={{
                    height: "40px",
                    paddingLeft: "36px",
                    fontSize: "13px",
                    borderRadius: "8px",
                  }}
                />
              </div>

              {buscando ? (
                <div
                  style={{
                    padding: "24px 12px",
                    textAlign: "center",
                    color: "#64748b",
                    fontSize: "13px",
                  }}
                >
                  Buscando en catálogo...
                </div>
              ) : !yaBusco ? (
                <div
                  style={{
                    padding: "24px 12px",
                    textAlign: "center",
                    color: "#64748b",
                    fontSize: "12px",
                  }}
                >
                  Escribe al menos 3 caracteres o una nómina numérica para buscar.
                </div>
              ) : resultados.length === 0 ? (
                <div
                  style={{
                    padding: "24px 16px",
                    textAlign: "center",
                    backgroundColor: "#f8fafc",
                    border: "1px solid #e2e8f0",
                    borderRadius: "10px",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: "10px",
                  }}
                >
                  <span style={{ fontSize: "13px", color: "#475569" }}>
                    No se encontraron alumnos en el catálogo.
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => setModalNuevoAbierto(true)}
                  >
                    <UserPlus size={15} />
                    Registrar en catálogo
                  </button>
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  {resultados.map((al) => {
                    const yaInscrito = nominasLocales.has(
                      (al.v_Nomina ?? "").trim().toUpperCase()
                    );
                    const inactivo = al.b_Vigente === false;
                    const deshabilitado = yaInscrito || inactivo || inscribiendo;

                    return (
                      <button
                        key={al.i_CveAlumno}
                        type="button"
                        disabled={deshabilitado}
                        onClick={() =>
                          inscribirEnLinea(
                            {
                              v_Nomina: al.v_Nomina,
                              v_Nombre: null,
                              v_CURP: null,
                              v_Puesto: null,
                              b_Vigente: true,
                            },
                            { v_Nombre: al.v_Nombre, v_Puesto: al.v_Puesto }
                          )
                        }
                        style={{
                          width: "100%",
                          textAlign: "left",
                          padding: "10px 12px",
                          borderRadius: "10px",
                          border: "1px solid #e2e8f0",
                          backgroundColor: deshabilitado ? "#f8fafc" : "#ffffff",
                          opacity: deshabilitado ? 0.7 : 1,
                          cursor: deshabilitado ? "not-allowed" : "pointer",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "10px",
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "8px",
                              flexWrap: "wrap",
                            }}
                          >
                            <span
                              className="font-mono"
                              style={{
                                fontSize: "12px",
                                fontWeight: 600,
                                color: "#2B8FCC",
                                backgroundColor: "#eef6fd",
                                padding: "1px 6px",
                                borderRadius: "6px",
                              }}
                            >
                              {al.v_Nomina}
                            </span>
                            <span
                              style={{
                                fontSize: "13px",
                                fontWeight: 600,
                                color: "#0f172a",
                              }}
                            >
                              {al.v_Nombre}
                            </span>
                          </div>
                          {al.v_Puesto && (
                            <div
                              style={{
                                fontSize: "12px",
                                color: "#64748b",
                                marginTop: "2px",
                              }}
                            >
                              {al.v_Puesto}
                            </div>
                          )}
                        </div>

                        {yaInscrito ? (
                          <span
                            style={{
                              fontSize: "11px",
                              fontWeight: 600,
                              color: "#1d4ed8",
                              backgroundColor: "#dbeafe",
                              padding: "2px 8px",
                              borderRadius: "999px",
                              whiteSpace: "nowrap",
                            }}
                          >
                            Ya inscrito
                          </span>
                        ) : inactivo ? (
                          <span
                            style={{
                              fontSize: "11px",
                              fontWeight: 600,
                              color: "#991b1b",
                              backgroundColor: "#fee2e2",
                              padding: "2px 8px",
                              borderRadius: "999px",
                              whiteSpace: "nowrap",
                            }}
                          >
                            Inactivo
                          </span>
                        ) : (
                          <span
                            style={{
                              fontSize: "12px",
                              fontWeight: 600,
                              color: "#2563eb",
                              whiteSpace: "nowrap",
                            }}
                          >
                            Inscribir
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Footer */}
            <div
              style={{
                padding: "14px 24px",
                borderTop: "1px solid #f1f5f9",
                display: "flex",
                justifyContent: "flex-end",
                backgroundColor: "#ffffff",
              }}
            >
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleCerrar}
                disabled={inscribiendo}
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      <ModalNuevoAlumno
        abierto={modalNuevoAbierto}
        idEmpresa={idEmpresa}
        valoresIniciales={valoresInicialesNuevo}
        zIndex={1200}
        onCerrar={() => setModalNuevoAbierto(false)}
        onGuardadoExitoso={(alumnoCreado) => {
          if (alumnoCreado?.v_Nomina) {
            inscribirEnLinea(
              {
                v_Nomina: alumnoCreado.v_Nomina,
                v_Nombre: null,
                v_CURP: null,
                v_Puesto: null,
                b_Vigente: true,
              },
              {
                v_Nombre: alumnoCreado.v_Nombre,
                v_Puesto: alumnoCreado.v_Puesto,
              }
            );
          }
        }}
      />
    </>
  );
};
