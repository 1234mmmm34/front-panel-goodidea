"use client";

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Award, CheckCircle2, Search, UserPlus, X } from "lucide-react";
import { useToast } from "@/context/ToastContext";
import { AlumnosCatalogoService } from "@/services/alumnosCatalogo.service";
import { formatearFechaTexto } from "@/lib/date-utils";
import { DateRangePickerPopover } from "@/components/ui/DateRangePickerPopover";
import { BadgeTipoServicio } from "@/components/ui/BadgeTipoServicio";
import { ModalNuevoAlumno } from "@/components/personal/ModalNuevoAlumno";
import type {
  AlumnoCatalogo,
  CursoAltaHistorial,
  HistorialAlumnoPostDto,
} from "@/types/alumnosCatalogo";

interface Props {
  abierto: boolean;
  idEmpresa: number;
  onCerrar: () => void;
  onGuardadoExitoso: () => void;
}

const suscribirVacio = () => () => {};

export const ModalNuevoRegistroHistorial: React.FC<Props> = ({
  abierto,
  idEmpresa,
  onCerrar,
  onGuardadoExitoso,
}) => {
  const { toast, confirmModal } = useToast();
  const mounted = useSyncExternalStore(
    suscribirVacio,
    () => true,
    () => false
  );

  // Sección 1: Curso
  const [fechaInicio, setFechaInicio] = useState("");
  const [fechaFin, setFechaFin] = useState("");
  const [cursos, setCursos] = useState<CursoAltaHistorial[]>([]);
  const [cargandoCursos, setCargandoCursos] = useState(false);
  const [searchCursoText, setSearchCursoText] = useState("");
  const [dropdownCursoAbierto, setDropdownCursoAbierto] = useState(false);
  const [cursoSeleccionado, setCursoSeleccionado] =
    useState<CursoAltaHistorial | null>(null);
  const dropdownCursoRef = useRef<HTMLDivElement>(null);

  // Sección 2: Alumno
  const [busquedaAlumno, setBusquedaAlumno] = useState("");
  const [resultadosAlumnos, setResultadosAlumnos] = useState<AlumnoCatalogo[]>([]);
  const [buscandoAlumnos, setBuscandoAlumnos] = useState(false);
  const [yaBuscoAlumno, setYaBuscoAlumno] = useState(false);
  const [alumnoSeleccionado, setAlumnoSeleccionado] =
    useState<AlumnoCatalogo | null>(null);
  const [modalNuevoAlumnoAbierto, setModalNuevoAlumnoAbierto] = useState(false);

  // Sección 3: Evaluación
  const [asistio, setAsistio] = useState<boolean | null>(null);
  const [evTeorica, setEvTeorica] = useState("");
  const [evPractica, setEvPractica] = useState("");
  const [evFinal, setEvFinal] = useState<"APROBADO" | "NO APROBADO" | null>(null);
  const [entregablesMarcados, setEntregablesMarcados] = useState<Set<number>>(
    () => new Set()
  );

  const [guardando, setGuardando] = useState(false);

  const resetearEstado = () => {
    setFechaInicio("");
    setFechaFin("");
    setCursos([]);
    setCargandoCursos(false);
    setSearchCursoText("");
    setDropdownCursoAbierto(false);
    setCursoSeleccionado(null);
    setBusquedaAlumno("");
    setResultadosAlumnos([]);
    setBuscandoAlumnos(false);
    setYaBuscoAlumno(false);
    setAlumnoSeleccionado(null);
    setModalNuevoAlumnoAbierto(false);
    setAsistio(null);
    setEvTeorica("");
    setEvPractica("");
    setEvFinal(null);
    setEntregablesMarcados(new Set());
    setGuardando(false);
  };

  const handleCerrar = () => {
    if (guardando) return;
    resetearEstado();
    onCerrar();
  };

  // Cerrar dropdown de curso al hacer click fuera
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownCursoRef.current &&
        !dropdownCursoRef.current.contains(e.target as Node)
      ) {
        setDropdownCursoAbierto(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Cargar cursos cuando abre el modal o cambia el rango de fechas
  useEffect(() => {
    if (!abierto || !idEmpresa) return;
    let cancelado = false;
    (async () => {
      setCargandoCursos(true);
      try {
        const lista = await AlumnosCatalogoService.getCursosAltaHistorial(
          idEmpresa,
          {
            fechaInicio: fechaInicio || undefined,
            fechaFin: fechaFin || undefined,
          }
        );
        if (!cancelado) {
          setCursos(lista);
        }
      } catch {
        if (!cancelado) {
          setCursos([]);
          toast.error("No se pudieron cargar los cursos.");
        }
      } finally {
        if (!cancelado) setCargandoCursos(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [abierto, idEmpresa, fechaInicio, fechaFin, toast]);

  // Filtro local de cursos por nombre, cotización u OC
  const cursosFiltrados = useMemo(() => {
    const q = searchCursoText.trim().toLowerCase();
    if (!q) return cursos;
    return cursos.filter((c) => {
      const nombre = (c.v_Curso || "").toLowerCase();
      const cot = (c.v_NoCotizacionGI || "").toLowerCase();
      const oc = (c.v_NoOrdenCompraCliente || "").toLowerCase();
      return nombre.includes(q) || cot.includes(q) || oc.includes(q);
    });
  }, [cursos, searchCursoText]);

  // Buscador de alumnos en catálogo (debounce 300 ms, ≥ 3 caracteres o numérico)
  useEffect(() => {
    if (!abierto || !cursoSeleccionado || alumnoSeleccionado) return;
    const q = busquedaAlumno.trim();
    const esNumerico = /^\d+$/.test(q);
    if (q.length < 3 && !(q.length > 0 && esNumerico)) return;

    let cancelado = false;
    const timer = setTimeout(async () => {
      setBuscandoAlumnos(true);
      try {
        const resp = await AlumnosCatalogoService.getAlumnosCatalogo(idEmpresa, {
          searchTerm: q,
          pagina: 1,
          tamano: 10,
        });
        if (!cancelado) {
          setResultadosAlumnos(resp.datos ?? []);
          setYaBuscoAlumno(true);
        }
      } catch {
        if (!cancelado) {
          setResultadosAlumnos([]);
          setYaBuscoAlumno(true);
        }
      } finally {
        if (!cancelado) setBuscandoAlumnos(false);
      }
    }, 300);

    return () => {
      cancelado = true;
      clearTimeout(timer);
    };
  }, [abierto, idEmpresa, cursoSeleccionado, alumnoSeleccionado, busquedaAlumno]);

  const valoresInicialesNuevo = useMemo(() => {
    const q = busquedaAlumno.trim();
    if (!q) return null;
    if (/^\d+$/.test(q)) {
      return { v_Nomina: q };
    }
    return { v_Nombre: q.toUpperCase() };
  }, [busquedaAlumno]);

  const handleSeleccionarCurso = (curso: CursoAltaHistorial) => {
    setCursoSeleccionado(curso);
    setSearchCursoText(curso.v_Curso);
    setDropdownCursoAbierto(false);
    setEntregablesMarcados(new Set());
  };

  const toggleEntregable = (idEntregable: number) => {
    setEntregablesMarcados((prev) => {
      const next = new Set(prev);
      if (next.has(idEntregable)) {
        next.delete(idEntregable);
      } else {
        next.add(idEntregable);
      }
      return next;
    });
  };

  const confirmarCupo = (curso: CursoAltaHistorial): Promise<boolean> => {
    if (
      curso.i_NumAlumnos == null ||
      curso.i_Inscritos < curso.i_NumAlumnos
    ) {
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      confirmModal({
        title: "Cupo lleno",
        message: `El curso ya tiene ${curso.i_Inscritos} de ${curso.i_NumAlumnos} inscritos. ¿Inscribir de todos modos?`,
        confirmText: "Inscribir de todos modos",
        cancelText: "Cancelar",
        variant: "warning",
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false),
      });
    });
  };

  const handleGuardar = async () => {
    if (!cursoSeleccionado || !alumnoSeleccionado || guardando) return;

    const continuar = await confirmarCupo(cursoSeleccionado);
    if (!continuar) return;

    const dto: HistorialAlumnoPostDto = {
      i_CveServAgendaDet: cursoSeleccionado.i_CveServAgendaDet,
      v_Nomina: alumnoSeleccionado.v_Nomina,
      b_Asistio: asistio,
      v_EvTeorica: evTeorica.trim() || null,
      v_EvPractica: evPractica.trim() || null,
      v_EvFinal: evFinal,
      Entregables: (cursoSeleccionado.Entregables || []).map((ent) => ({
        i_CveAgendaEntregable: ent.i_CveAgendaEntregable,
        b_Entregado: entregablesMarcados.has(ent.i_CveAgendaEntregable),
      })),
    };

    setGuardando(true);
    try {
      const res = await AlumnosCatalogoService.postHistorialAlumno(dto);
      if (res.exito) {
        toast.success("Registro agregado al historial.");
        onGuardadoExitoso();
        resetearEstado();
        onCerrar();
      } else {
        toast.error(res.error || "Error al registrar al alumno en el historial.");
      }
    } finally {
      setGuardando(false);
    }
  };

  if (!abierto || !mounted) return null;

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
              maxWidth: "680px",
              width: "100%",
              maxHeight: "92vh",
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
              className="modal-header shrink-0"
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
                  <Award size={20} />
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
                    Nuevo registro en historial
                  </h3>
                  <p style={{ fontSize: "12px", color: "#64748b", margin: 0 }}>
                    Inscribe a un alumno en un curso y captura su evaluación y entregables.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="btn-icon"
                onClick={handleCerrar}
                disabled={guardando}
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
                gap: "18px",
              }}
            >
              {/* Sección 1 — Curso */}
              <div
                style={{
                  border: "1px solid #e2e8f0",
                  borderRadius: "12px",
                  padding: "14px 16px",
                  backgroundColor: "#f8fafc",
                  display: "flex",
                  flexDirection: "column",
                  gap: "12px",
                }}
              >
                <div
                  style={{
                    fontSize: "12px",
                    fontWeight: 700,
                    color: "#0f172a",
                    textTransform: "uppercase",
                    letterSpacing: "0.03em",
                  }}
                >
                  1. Curso
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "minmax(200px, 230px) 1fr",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  {/* Fecha */}
                  <div>
                    <label
                      style={{
                        fontSize: "11px",
                        fontWeight: 600,
                        color: "#4a6580",
                        display: "block",
                        marginBottom: "4px",
                      }}
                    >
                      Fecha
                    </label>
                    <DateRangePickerPopover
                      enPortal
                      fechaInicio={fechaInicio}
                      fechaFin={fechaFin}
                      placeholder="Todas las fechas"
                      onChangeRange={(inicio, fin) => {
                        setFechaInicio(inicio);
                        setFechaFin(fin);
                      }}
                      onLimpiar={() => {
                        setFechaInicio("");
                        setFechaFin("");
                      }}
                      style={{ width: "100%", height: "36px" }}
                    />
                  </div>

                  {/* Buscador de curso */}
                  <div ref={dropdownCursoRef} style={{ position: "relative" }}>
                    <label
                      style={{
                        fontSize: "11px",
                        fontWeight: 600,
                        color: "#4a6580",
                        display: "block",
                        marginBottom: "4px",
                      }}
                    >
                      Curso
                    </label>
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
                        style={{
                          borderRadius: "8px",
                          height: "36px",
                          fontSize: "13px",
                          paddingLeft: "36px",
                          paddingRight: searchCursoText ? "30px" : "12px",
                          border: "1px solid #d0dce8",
                          backgroundColor: "#ffffff",
                        }}
                        placeholder="Escribe el nombre, cotización u OC"
                        value={searchCursoText}
                        onFocus={() => setDropdownCursoAbierto(true)}
                        onChange={(e) => {
                          setSearchCursoText(e.target.value);
                          setDropdownCursoAbierto(true);
                          if (cursoSeleccionado && e.target.value !== cursoSeleccionado.v_Curso) {
                            setCursoSeleccionado(null);
                            setEntregablesMarcados(new Set());
                          }
                        }}
                      />
                      {searchCursoText && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchCursoText("");
                            setCursoSeleccionado(null);
                            setEntregablesMarcados(new Set());
                            setDropdownCursoAbierto(true);
                          }}
                          style={{
                            position: "absolute",
                            right: "8px",
                            top: "50%",
                            transform: "translateY(-50%)",
                            background: "none",
                            border: "none",
                            color: "#94a3b8",
                            cursor: "pointer",
                          }}
                        >
                          ✕
                        </button>
                      )}
                    </div>

                    {dropdownCursoAbierto && (
                      <div
                        className="custom-scrollbar"
                        style={{
                          position: "absolute",
                          top: "100%",
                          left: 0,
                          right: 0,
                          backgroundColor: "#ffffff",
                          borderRadius: "10px",
                          border: "1px solid #cbd5e1",
                          boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.15)",
                          maxHeight: "260px",
                          overflowY: "auto",
                          zIndex: 1000,
                          marginTop: "4px",
                        }}
                      >
                        {cargandoCursos ? (
                          <div
                            style={{
                              padding: "12px",
                              fontSize: "13px",
                              color: "#64748b",
                              textAlign: "center",
                            }}
                          >
                            Cargando cursos...
                          </div>
                        ) : cursosFiltrados.length === 0 ? (
                          <div
                            style={{
                              padding: "12px",
                              fontSize: "13px",
                              color: "#64748b",
                              textAlign: "center",
                            }}
                          >
                            No hay cursos en esas fechas
                          </div>
                        ) : (
                          cursosFiltrados.map((curso) => {
                            const refs = [
                              curso.v_NoCotizacionGI
                                ? `Cot. ${curso.v_NoCotizacionGI}`
                                : null,
                              curso.v_NoOrdenCompraCliente
                                ? `OC ${curso.v_NoOrdenCompraCliente}`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ");

                            const cupoTexto =
                              curso.i_NumAlumnos != null
                                ? `${curso.i_Inscritos}/${curso.i_NumAlumnos} inscritos`
                                : `${curso.i_Inscritos} inscritos`;

                            return (
                              <div
                                key={curso.i_CveServAgendaDet}
                                onClick={() => handleSeleccionarCurso(curso)}
                                style={{
                                  padding: "10px 14px",
                                  borderBottom: "1px solid #f1f5f9",
                                  cursor: "pointer",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  gap: "10px",
                                  transition: "background-color 0.15s ease",
                                }}
                                onMouseEnter={(e) =>
                                  (e.currentTarget.style.backgroundColor = "#f4f8fc")
                                }
                                onMouseLeave={(e) =>
                                  (e.currentTarget.style.backgroundColor = "transparent")
                                }
                              >
                                <div style={{ minWidth: 0, flex: 1 }}>
                                  <div
                                    style={{
                                      fontWeight: 600,
                                      color: "#1e3a5f",
                                      fontSize: "13px",
                                    }}
                                  >
                                    {curso.v_Curso}
                                  </div>
                                  <div
                                    style={{
                                      fontSize: "11px",
                                      color: "#64748b",
                                      marginTop: "2px",
                                    }}
                                  >
                                    {curso.d_FechaInicio
                                      ? formatearFechaTexto(curso.d_FechaInicio)
                                      : "Sin fecha"}{" "}
                                    · {cupoTexto}
                                  </div>
                                </div>

                                <div
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: "8px",
                                    flexShrink: 0,
                                  }}
                                >
                                  <BadgeTipoServicio
                                    tipoServicio={null}
                                    idTipoServicio={2}
                                  />
                                  {refs && (
                                    <span
                                      style={{
                                        fontSize: "11px",
                                        color: "#64748b",
                                        fontWeight: 600,
                                      }}
                                    >
                                      {refs}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Sección 2 — Alumno */}
              <div
                style={{
                  border: "1px solid #e2e8f0",
                  borderRadius: "12px",
                  padding: "14px 16px",
                  backgroundColor: cursoSeleccionado ? "#ffffff" : "#f8fafc",
                  opacity: cursoSeleccionado ? 1 : 0.65,
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                }}
              >
                <div
                  style={{
                    fontSize: "12px",
                    fontWeight: 700,
                    color: "#0f172a",
                    textTransform: "uppercase",
                    letterSpacing: "0.03em",
                  }}
                >
                  2. Alumno
                </div>

                {!cursoSeleccionado ? (
                  <div style={{ fontSize: "12px", color: "#64748b" }}>
                    Selecciona primero un curso para buscar o dar de alta al alumno.
                  </div>
                ) : alumnoSeleccionado ? (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "12px",
                      padding: "10px 14px",
                      borderRadius: "10px",
                      border: "1px solid #bfdbfe",
                      backgroundColor: "#eff6ff",
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          flexWrap: "wrap",
                        }}
                      >
                        <CheckCircle2 size={16} style={{ color: "#2563eb" }} />
                        <span
                          className="font-mono"
                          style={{
                            fontSize: "12px",
                            fontWeight: 600,
                            color: "#1d4ed8",
                            backgroundColor: "#dbeafe",
                            padding: "1px 6px",
                            borderRadius: "6px",
                          }}
                        >
                          {alumnoSeleccionado.v_Nomina}
                        </span>
                        <span
                          style={{
                            fontSize: "13px",
                            fontWeight: 700,
                            color: "#0f172a",
                          }}
                        >
                          {alumnoSeleccionado.v_Nombre}
                        </span>
                      </div>
                      {alumnoSeleccionado.v_Puesto && (
                        <div
                          style={{
                            fontSize: "12px",
                            color: "#475569",
                            marginTop: "2px",
                            paddingLeft: "24px",
                          }}
                        >
                          {alumnoSeleccionado.v_Puesto}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setAlumnoSeleccionado(null);
                        setBusquedaAlumno("");
                        setResultadosAlumnos([]);
                        setYaBuscoAlumno(false);
                      }}
                    >
                      Cambiar
                    </button>
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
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
                        placeholder="Buscar por nómina o nombre..."
                        value={busquedaAlumno}
                        onChange={(e) => {
                          const val = e.target.value;
                          setBusquedaAlumno(val);
                          const q = val.trim();
                          const esNumerico = /^\d+$/.test(q);
                          if (q.length < 3 && !(q.length > 0 && esNumerico)) {
                            setResultadosAlumnos([]);
                            setYaBuscoAlumno(false);
                            setBuscandoAlumnos(false);
                          }
                        }}
                        style={{
                          height: "36px",
                          paddingLeft: "36px",
                          fontSize: "13px",
                          borderRadius: "8px",
                        }}
                      />
                    </div>

                    {buscandoAlumnos ? (
                      <div
                        style={{
                          fontSize: "12px",
                          color: "#64748b",
                          textAlign: "center",
                          padding: "10px",
                        }}
                      >
                        Buscando en catálogo...
                      </div>
                    ) : !yaBuscoAlumno ? (
                      <div style={{ fontSize: "12px", color: "#64748b" }}>
                        Escribe al menos 3 caracteres o una nómina numérica para buscar.
                      </div>
                    ) : resultadosAlumnos.length === 0 ? (
                      <div
                        style={{
                          padding: "14px",
                          borderRadius: "10px",
                          border: "1px solid #e2e8f0",
                          backgroundColor: "#f8fafc",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "10px",
                          flexWrap: "wrap",
                        }}
                      >
                        <span style={{ fontSize: "12px", color: "#475569" }}>
                          No se encontraron alumnos en el catálogo.
                        </span>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => setModalNuevoAlumnoAbierto(true)}
                        >
                          <UserPlus size={14} />
                          Dar de alta en el catálogo
                        </button>
                      </div>
                    ) : (
                      <div
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: "6px",
                          maxHeight: "190px",
                          overflowY: "auto",
                        }}
                      >
                        {resultadosAlumnos.map((al) => {
                          const inactivo = al.b_Vigente === false;
                          return (
                            <button
                              key={al.i_CveAlumno}
                              type="button"
                              disabled={inactivo}
                              onClick={() => setAlumnoSeleccionado(al)}
                              style={{
                                width: "100%",
                                textAlign: "left",
                                padding: "8px 12px",
                                borderRadius: "8px",
                                border: "1px solid #e2e8f0",
                                backgroundColor: inactivo ? "#f8fafc" : "#ffffff",
                                opacity: inactivo ? 0.65 : 1,
                                cursor: inactivo ? "not-allowed" : "pointer",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: "10px",
                              }}
                            >
                              <div style={{ minWidth: 0 }}>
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
                                      fontSize: "11px",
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
                                      fontSize: "11px",
                                      color: "#64748b",
                                      marginTop: "2px",
                                    }}
                                  >
                                    {al.v_Puesto}
                                  </div>
                                )}
                              </div>
                              {inactivo ? (
                                <span
                                  style={{
                                    fontSize: "11px",
                                    fontWeight: 600,
                                    color: "#991b1b",
                                    backgroundColor: "#fee2e2",
                                    padding: "2px 8px",
                                    borderRadius: "999px",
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
                                  }}
                                >
                                  Seleccionar
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Sección 3 — Evaluación */}
              <div
                style={{
                  border: "1px solid #e2e8f0",
                  borderRadius: "12px",
                  padding: "14px 16px",
                  backgroundColor: "#ffffff",
                  display: "flex",
                  flexDirection: "column",
                  gap: "12px",
                }}
              >
                <div
                  style={{
                    fontSize: "12px",
                    fontWeight: 700,
                    color: "#0f172a",
                    textTransform: "uppercase",
                    letterSpacing: "0.03em",
                  }}
                >
                  3. Evaluación
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
                    gap: "12px",
                  }}
                >
                  {/* Asistió */}
                  <div>
                    <label
                      style={{
                        fontSize: "11px",
                        fontWeight: 600,
                        color: "#4a6580",
                        display: "block",
                        marginBottom: "4px",
                      }}
                    >
                      Asistió
                    </label>
                    <select
                      className="form-control"
                      style={{
                        height: "36px",
                        fontSize: "13px",
                        borderRadius: "8px",
                        backgroundColor: "#ffffff",
                      }}
                      value={asistio === null ? "" : asistio ? "true" : "false"}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAsistio(val === "" ? null : val === "true");
                      }}
                    >
                      <option value="">Pendiente</option>
                      <option value="true">Sí</option>
                      <option value="false">No</option>
                    </select>
                  </div>

                  {/* EV Teórica */}
                  <div>
                    <label
                      style={{
                        fontSize: "11px",
                        fontWeight: 600,
                        color: "#4a6580",
                        display: "block",
                        marginBottom: "4px",
                      }}
                    >
                      EV teórica
                    </label>
                    <input
                      type="text"
                      maxLength={10}
                      className="form-control"
                      style={{ height: "36px", fontSize: "13px", borderRadius: "8px" }}
                      placeholder="Ej. 9.5"
                      value={evTeorica}
                      onChange={(e) => setEvTeorica(e.target.value)}
                    />
                  </div>

                  {/* EV Práctica */}
                  <div>
                    <label
                      style={{
                        fontSize: "11px",
                        fontWeight: 600,
                        color: "#4a6580",
                        display: "block",
                        marginBottom: "4px",
                      }}
                    >
                      EV práctica
                    </label>
                    <input
                      type="text"
                      maxLength={10}
                      className="form-control"
                      style={{ height: "36px", fontSize: "13px", borderRadius: "8px" }}
                      placeholder="Ej. 10"
                      value={evPractica}
                      onChange={(e) => setEvPractica(e.target.value)}
                    />
                  </div>

                  {/* EV Final */}
                  <div>
                    <label
                      style={{
                        fontSize: "11px",
                        fontWeight: 600,
                        color: "#4a6580",
                        display: "block",
                        marginBottom: "4px",
                      }}
                    >
                      EV final
                    </label>
                    <select
                      className="form-control"
                      style={{
                        height: "36px",
                        fontSize: "13px",
                        borderRadius: "8px",
                        backgroundColor: "#ffffff",
                      }}
                      value={evFinal ?? ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEvFinal(
                          val === "APROBADO" || val === "NO APROBADO" ? val : null
                        );
                      }}
                    >
                      <option value="">Pendiente</option>
                      <option value="APROBADO">Aprobado</option>
                      <option value="NO APROBADO">No aprobado</option>
                    </select>
                  </div>
                </div>

                {/* Entregables del curso */}
                {cursoSeleccionado &&
                  cursoSeleccionado.Entregables &&
                  cursoSeleccionado.Entregables.length > 0 && (
                    <div
                      style={{
                        paddingTop: "8px",
                        borderTop: "1px solid #f1f5f9",
                      }}
                    >
                      <div
                        style={{
                          fontSize: "11px",
                          fontWeight: 600,
                          color: "#4a6580",
                          marginBottom: "8px",
                        }}
                      >
                        Entregables
                      </div>
                      <div
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          gap: "10px",
                        }}
                      >
                        {cursoSeleccionado.Entregables.map((ent) => {
                          const marcado = entregablesMarcados.has(
                            ent.i_CveAgendaEntregable
                          );
                          return (
                            <label
                              key={ent.i_CveAgendaEntregable}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "6px",
                                padding: "6px 10px",
                                borderRadius: "8px",
                                border: marcado
                                  ? "1px solid #93c5fd"
                                  : "1px solid #e2e8f0",
                                backgroundColor: marcado ? "#eff6ff" : "#f8fafc",
                                fontSize: "12px",
                                fontWeight: 500,
                                color: "#1e293b",
                                cursor: "pointer",
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={marcado}
                                onChange={() =>
                                  toggleEntregable(ent.i_CveAgendaEntregable)
                                }
                              />
                              <span>{ent.v_Entregable}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
              </div>
            </div>

            {/* Footer */}
            <div
              style={{
                padding: "16px 24px",
                borderTop: "1px solid #f1f5f9",
                display: "flex",
                alignItems: "center",
                justifyContent: "flex-end",
                gap: "10px",
                backgroundColor: "#ffffff",
              }}
            >
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleCerrar}
                disabled={guardando}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleGuardar}
                disabled={!cursoSeleccionado || !alumnoSeleccionado || guardando}
              >
                {guardando ? "Guardando..." : "Guardar"}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      <ModalNuevoAlumno
        abierto={modalNuevoAlumnoAbierto}
        idEmpresa={idEmpresa}
        valoresIniciales={valoresInicialesNuevo}
        zIndex={1200}
        onCerrar={() => setModalNuevoAlumnoAbierto(false)}
        onGuardadoExitoso={(alumnoCreado) => {
          if (alumnoCreado) {
            setAlumnoSeleccionado(alumnoCreado);
          }
        }}
      />
    </>
  );
};
