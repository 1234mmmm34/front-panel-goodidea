"use client";

import React, { useMemo, useState, useSyncExternalStore } from "react";
import { fechaLocalSinZona } from "@/services/asistencia.service";
import type {
  AsistenciaAlumno,
  AsistenciaCalificacion,
  CursoAsistenciaDia,
} from "@/types/asistencia";

interface Props {
  curso: CursoAsistenciaDia;
  calificacionesPendientes: AsistenciaCalificacion[];
  onGuardarCalificaciones: (
    nuevas: AsistenciaCalificacion[]
  ) => Promise<void> | void;
}

interface FilaCalificacion {
  i_CveAlumnoAgenda: number;
  v_Nomina: string | null;
  v_Nombre: string | null;
  b_AsistioCurso: boolean | null;
  deshabilitado: boolean;
  tieneLocal: boolean;
  origEvTeorica: string;
  origEvPractica: string;
  origEvFinal: "APROBADO" | "NO APROBADO" | null;
  evTeorica: string;
  evPractica: string;
  evFinal: "APROBADO" | "NO APROBADO" | null;
}

function normalizarEvFinal(
  val: string | null | undefined
): "APROBADO" | "NO APROBADO" | null {
  const norm = (val || "").trim().toUpperCase();
  if (norm === "APROBADO") return "APROBADO";
  if (norm === "NO APROBADO") return "NO APROBADO";
  return null;
}

function filaHaCambiado(f: FilaCalificacion): boolean {
  if (f.deshabilitado) return false;
  if (f.origEvTeorica.trim() !== f.evTeorica.trim()) return true;
  if (f.origEvPractica.trim() !== f.evPractica.trim()) return true;
  if (f.origEvFinal !== f.evFinal) return true;
  return false;
}

function construirFilasIniciales(
  inscritos: AsistenciaAlumno[],
  pendientes: AsistenciaCalificacion[]
): FilaCalificacion[] {
  const mapaPend = new Map<number, AsistenciaCalificacion>();
  for (const p of pendientes) {
    mapaPend.set(p.i_CveAlumnoAgenda, p);
  }

  const vistos = new Set<number>();
  const filas: FilaCalificacion[] = [];

  for (const al of inscritos) {
    if (vistos.has(al.i_CveAlumnoAgenda)) continue;
    vistos.add(al.i_CveAlumnoAgenda);

    const pend = mapaPend.get(al.i_CveAlumnoAgenda);
    const evTeoBase = pend ? pend.v_EvTeorica || "" : al.v_EvTeorica || "";
    const evPracBase = pend ? pend.v_EvPractica || "" : al.v_EvPractica || "";
    const evFinBase = normalizarEvFinal(pend ? pend.v_EvFinal : al.v_EvFinal);

    filas.push({
      i_CveAlumnoAgenda: al.i_CveAlumnoAgenda,
      v_Nomina: al.v_Nomina,
      v_Nombre: al.v_Nombre,
      b_AsistioCurso: al.b_AsistioCurso ?? null,
      deshabilitado: al.i_CveAlumnoAgenda < 0,
      tieneLocal: Boolean(pend),
      origEvTeorica: evTeoBase,
      origEvPractica: evPracBase,
      origEvFinal: evFinBase,
      evTeorica: evTeoBase,
      evPractica: evPracBase,
      evFinal: evFinBase,
    });
  }

  return filas;
}

const suscribirMediaQuery = (cb: () => void) => {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia("(max-width: 767px)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

const obtenerEsMovil = () =>
  typeof window !== "undefined"
    ? window.matchMedia("(max-width: 767px)").matches
    : false;

export const CalificacionCursoTab: React.FC<Props> = ({
  curso,
  calificacionesPendientes,
  onGuardarCalificaciones,
}) => {
  const esMovil = useSyncExternalStore(
    suscribirMediaQuery,
    obtenerEsMovil,
    () => false
  );

  const [filas, setFilas] = useState<FilaCalificacion[]>(() =>
    construirFilasIniciales(
      curso.sesionEnPuerta.inscritos ?? [],
      calificacionesPendientes
    )
  );
  const [guardando, setGuardando] = useState(false);

  const conteos = useMemo(() => {
    let aprobados = 0;
    let noAprobados = 0;
    let pendientes = 0;
    for (const f of filas) {
      if (f.evFinal === "APROBADO") aprobados++;
      else if (f.evFinal === "NO APROBADO") noAprobados++;
      else pendientes++;
    }
    return { aprobados, noAprobados, pendientes };
  }, [filas]);

  const cambiosSinGuardar = useMemo(
    () => filas.filter(filaHaCambiado).length,
    [filas]
  );

  const handleDescartar = () => {
    setFilas(
      construirFilasIniciales(
        curso.sesionEnPuerta.inscritos ?? [],
        calificacionesPendientes
      )
    );
  };

  const handleGuardar = async () => {
    if (guardando) return;
    const modificadas = filas.filter(filaHaCambiado);
    if (modificadas.length === 0) return;

    setGuardando(true);
    try {
      const fecha = fechaLocalSinZona();
      const lista: AsistenciaCalificacion[] = modificadas.map((f) => ({
        i_CveAlumnoAgenda: f.i_CveAlumnoAgenda,
        i_CveServAgendaDet: curso.i_CveServAgendaDet,
        v_EvTeorica: f.evTeorica.trim() === "" ? null : f.evTeorica.trim(),
        v_EvPractica: f.evPractica.trim() === "" ? null : f.evPractica.trim(),
        v_EvFinal: f.evFinal,
        Entregables: [],
        d_FechaCaptura: fecha,
      }));
      await onGuardarCalificaciones(lista);
      setFilas((prev) =>
        prev.map((f) => {
          const fueGuardada = modificadas.some(
            (m) => m.i_CveAlumnoAgenda === f.i_CveAlumnoAgenda
          );
          if (!fueGuardada) return f;
          return {
            ...f,
            tieneLocal: true,
            origEvTeorica: f.evTeorica,
            origEvPractica: f.evPractica,
            origEvFinal: f.evFinal,
          };
        })
      );
    } finally {
      setGuardando(false);
    }
  };

  const badgeAsistio = (val: boolean | null) =>
    val === true
      ? { text: "Sí", bg: "#dcfce7", color: "#15803d" }
      : val === false
      ? { text: "No", bg: "#fee2e2", color: "#b91c1c" }
      : { text: "Pendiente", bg: "#f1f5f9", color: "#64748b" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      {/* Contadores */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, 1fr)",
          gap: "8px",
        }}
      >
        <div
          style={{
            backgroundColor: "#ecfdf5",
            border: "1px solid #a7f3d0",
            borderRadius: "10px",
            padding: "10px",
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: "16px", fontWeight: 700, color: "#047857" }}>
            {conteos.aprobados}
          </div>
          <div style={{ fontSize: "11px", fontWeight: 600, color: "#065f46" }}>
            Aprobados
          </div>
        </div>

        <div
          style={{
            backgroundColor: "#fef2f2",
            border: "1px solid #fecaca",
            borderRadius: "10px",
            padding: "10px",
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: "16px", fontWeight: 700, color: "#b91c1c" }}>
            {conteos.noAprobados}
          </div>
          <div style={{ fontSize: "11px", fontWeight: 600, color: "#991b1b" }}>
            No aprobados
          </div>
        </div>

        <div
          style={{
            backgroundColor: "#f8fafc",
            border: "1px solid #cbd5e1",
            borderRadius: "10px",
            padding: "10px",
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: "16px", fontWeight: 700, color: "#475569" }}>
            {conteos.pendientes}
          </div>
          <div style={{ fontSize: "11px", fontWeight: 600, color: "#64748b" }}>
            Pendientes
          </div>
        </div>
      </div>

      {/* Listado */}
      {filas.length === 0 ? (
        <div
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: "12px",
            padding: "32px 16px",
            textAlign: "center",
            color: "#64748b",
            fontSize: "13px",
          }}
        >
          No hay alumnos inscritos en este curso.
        </div>
      ) : esMovil ? (
        /* Vista móvil: una card por alumno */
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "8px",
            paddingBottom: "96px",
          }}
        >
          {filas.map((f) => {
            const asistioUI = badgeAsistio(f.b_AsistioCurso);
            return (
              <div
                key={f.i_CveAlumnoAgenda}
                style={{
                  backgroundColor: "#ffffff",
                  border: "1px solid #e2e8f0",
                  borderRadius: "12px",
                  padding: "12px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                  opacity: f.deshabilitado ? 0.65 : 1,
                }}
              >
                {/* Renglón 1: nómina + nombre + badge Asistió */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    justifyContent: "space-between",
                    gap: "8px",
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: "6px",
                      }}
                    >
                      {f.v_Nomina && (
                        <span
                          className="font-mono"
                          style={{
                            fontSize: "11px",
                            fontWeight: 600,
                            color: "#2B8FCC",
                            backgroundColor: "#eef6fd",
                            padding: "2px 6px",
                            borderRadius: "6px",
                            flexShrink: 0,
                          }}
                        >
                          {f.v_Nomina}
                        </span>
                      )}
                      <span
                        style={{
                          fontSize: "14px",
                          fontWeight: 600,
                          color: "#0f172a",
                          lineHeight: 1.3,
                          display: "-webkit-box",
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: "vertical",
                          overflow: "hidden",
                        }}
                      >
                        {f.v_Nombre || "Sin nombre"}
                      </span>
                    </div>

                    {(f.tieneLocal || f.deshabilitado) && (
                      <div
                        style={{
                          display: "flex",
                          gap: "6px",
                          marginTop: "4px",
                          flexWrap: "wrap",
                        }}
                      >
                        {f.deshabilitado && (
                          <span
                            style={{
                              fontSize: "10px",
                              fontWeight: 600,
                              color: "#1d4ed8",
                              backgroundColor: "#dbeafe",
                              padding: "1px 6px",
                              borderRadius: "999px",
                            }}
                          >
                            Por sincronizar
                          </span>
                        )}
                        {f.tieneLocal && (
                          <span
                            style={{
                              fontSize: "10px",
                              fontWeight: 600,
                              color: "#b45309",
                              backgroundColor: "#fef3c7",
                              padding: "1px 6px",
                              borderRadius: "999px",
                            }}
                          >
                            Local
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <span
                    style={{
                      display: "inline-block",
                      padding: "3px 8px",
                      borderRadius: "999px",
                      fontSize: "11px",
                      fontWeight: 600,
                      backgroundColor: asistioUI.bg,
                      color: asistioUI.color,
                      flexShrink: 0,
                    }}
                  >
                    {asistioUI.text}
                  </span>
                </div>

                {/* Renglón 2: Teórica | Práctica | Final */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr 1.3fr",
                    gap: "8px",
                  }}
                >
                  <div>
                    <label
                      style={{
                        fontSize: "11px",
                        color: "#64748b",
                        display: "block",
                        marginBottom: "4px",
                        fontWeight: 600,
                      }}
                    >
                      Teórica
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      maxLength={10}
                      disabled={f.deshabilitado}
                      value={f.evTeorica}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFilas((prev) =>
                          prev.map((item) =>
                            item.i_CveAlumnoAgenda === f.i_CveAlumnoAgenda
                              ? { ...item, evTeorica: val }
                              : item
                          )
                        );
                      }}
                      placeholder="—"
                      className="form-control"
                      style={{
                        height: "40px",
                        fontSize: "16px",
                        borderRadius: "8px",
                        padding: "6px 8px",
                      }}
                    />
                  </div>

                  <div>
                    <label
                      style={{
                        fontSize: "11px",
                        color: "#64748b",
                        display: "block",
                        marginBottom: "4px",
                        fontWeight: 600,
                      }}
                    >
                      Práctica
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      maxLength={10}
                      disabled={f.deshabilitado}
                      value={f.evPractica}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFilas((prev) =>
                          prev.map((item) =>
                            item.i_CveAlumnoAgenda === f.i_CveAlumnoAgenda
                              ? { ...item, evPractica: val }
                              : item
                          )
                        );
                      }}
                      placeholder="—"
                      className="form-control"
                      style={{
                        height: "40px",
                        fontSize: "16px",
                        borderRadius: "8px",
                        padding: "6px 8px",
                      }}
                    />
                  </div>

                  <div>
                    <label
                      style={{
                        fontSize: "11px",
                        color: "#64748b",
                        display: "block",
                        marginBottom: "4px",
                        fontWeight: 600,
                      }}
                    >
                      Final
                    </label>
                    <select
                      disabled={f.deshabilitado}
                      value={f.evFinal ?? ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        const nextVal =
                          val === "APROBADO" || val === "NO APROBADO"
                            ? val
                            : null;
                        setFilas((prev) =>
                          prev.map((item) =>
                            item.i_CveAlumnoAgenda === f.i_CveAlumnoAgenda
                              ? { ...item, evFinal: nextVal }
                              : item
                          )
                        );
                      }}
                      className="form-control"
                      style={{
                        height: "40px",
                        fontSize: "16px",
                        borderRadius: "8px",
                        padding: "6px 6px",
                        backgroundColor: "#ffffff",
                      }}
                    >
                      <option value="">Pendiente</option>
                      <option value="APROBADO">Aprobado</option>
                      <option value="NO APROBADO">No aprob.</option>
                    </select>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Vista escritorio (>= 768px): tabla sin Entregables */
        <div
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: "14px",
            overflowX: "auto",
            paddingBottom: "80px",
          }}
        >
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: "12px",
              minWidth: "620px",
            }}
          >
            <thead>
              <tr
                style={{
                  borderBottom: "1px solid #e2e8f0",
                  color: "#475569",
                  textAlign: "left",
                }}
              >
                <th style={{ padding: "10px 12px", width: "100px" }}>Nómina</th>
                <th style={{ padding: "10px 12px", minWidth: "200px" }}>Nombre</th>
                <th style={{ padding: "10px 12px", width: "100px" }}>Asistió</th>
                <th style={{ padding: "10px 12px", width: "110px" }}>EV teórica</th>
                <th style={{ padding: "10px 12px", width: "110px" }}>EV práctica</th>
                <th style={{ padding: "10px 12px", width: "145px" }}>EV final</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => {
                const asistioUI = badgeAsistio(f.b_AsistioCurso);
                return (
                  <tr
                    key={f.i_CveAlumnoAgenda}
                    style={{
                      borderBottom: "1px solid #f1f5f9",
                      opacity: f.deshabilitado ? 0.6 : 1,
                    }}
                  >
                    <td style={{ padding: "10px 12px", verticalAlign: "middle" }}>
                      <span
                        className="font-mono"
                        style={{
                          fontSize: "11px",
                          fontWeight: 600,
                          color: "#2B8FCC",
                          backgroundColor: "#eef6fd",
                          padding: "2px 6px",
                          borderRadius: "6px",
                        }}
                      >
                        {f.v_Nomina || "—"}
                      </span>
                    </td>
                    <td style={{ padding: "10px 12px", verticalAlign: "middle" }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "6px",
                          flexWrap: "wrap",
                        }}
                      >
                        <span style={{ fontWeight: 600, color: "#0f172a" }}>
                          {f.v_Nombre || "Sin nombre"}
                        </span>
                        {f.deshabilitado && (
                          <span
                            style={{
                              fontSize: "10px",
                              fontWeight: 600,
                              color: "#1d4ed8",
                              backgroundColor: "#dbeafe",
                              padding: "1px 6px",
                              borderRadius: "999px",
                            }}
                          >
                            Por sincronizar
                          </span>
                        )}
                        {f.tieneLocal && (
                          <span
                            style={{
                              fontSize: "10px",
                              fontWeight: 600,
                              color: "#b45309",
                              backgroundColor: "#fef3c7",
                              padding: "1px 6px",
                              borderRadius: "999px",
                            }}
                          >
                            Local
                          </span>
                        )}
                      </div>
                    </td>
                    <td style={{ padding: "10px 12px", verticalAlign: "middle" }}>
                      <span
                        style={{
                          display: "inline-block",
                          padding: "2px 8px",
                          borderRadius: "999px",
                          fontSize: "11px",
                          fontWeight: 600,
                          backgroundColor: asistioUI.bg,
                          color: asistioUI.color,
                        }}
                      >
                        {asistioUI.text}
                      </span>
                    </td>
                    <td style={{ padding: "10px 12px", verticalAlign: "middle" }}>
                      <input
                        type="text"
                        inputMode="decimal"
                        maxLength={10}
                        disabled={f.deshabilitado}
                        value={f.evTeorica}
                        onChange={(e) => {
                          const val = e.target.value;
                          setFilas((prev) =>
                            prev.map((item) =>
                              item.i_CveAlumnoAgenda === f.i_CveAlumnoAgenda
                                ? { ...item, evTeorica: val }
                                : item
                            )
                          );
                        }}
                        placeholder="—"
                        className="form-control"
                        style={{
                          height: "34px",
                          fontSize: "13px",
                          borderRadius: "6px",
                          padding: "4px 8px",
                        }}
                      />
                    </td>
                    <td style={{ padding: "10px 12px", verticalAlign: "middle" }}>
                      <input
                        type="text"
                        inputMode="decimal"
                        maxLength={10}
                        disabled={f.deshabilitado}
                        value={f.evPractica}
                        onChange={(e) => {
                          const val = e.target.value;
                          setFilas((prev) =>
                            prev.map((item) =>
                              item.i_CveAlumnoAgenda === f.i_CveAlumnoAgenda
                                ? { ...item, evPractica: val }
                                : item
                            )
                          );
                        }}
                        placeholder="—"
                        className="form-control"
                        style={{
                          height: "34px",
                          fontSize: "13px",
                          borderRadius: "6px",
                          padding: "4px 8px",
                        }}
                      />
                    </td>
                    <td style={{ padding: "10px 12px", verticalAlign: "middle" }}>
                      <select
                        disabled={f.deshabilitado}
                        value={f.evFinal ?? ""}
                        onChange={(e) => {
                          const val = e.target.value;
                          const nextVal =
                            val === "APROBADO" || val === "NO APROBADO"
                              ? val
                              : null;
                          setFilas((prev) =>
                            prev.map((item) =>
                              item.i_CveAlumnoAgenda === f.i_CveAlumnoAgenda
                                ? { ...item, evFinal: nextVal }
                                : item
                            )
                          );
                        }}
                        className="form-control"
                        style={{
                          height: "34px",
                          fontSize: "13px",
                          borderRadius: "6px",
                          padding: "4px 6px",
                          backgroundColor: "#ffffff",
                        }}
                      >
                        <option value="">Pendiente</option>
                        <option value="APROBADO">Aprobado</option>
                        <option value="NO APROBADO">No aprobado</option>
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Barra sticky de guardar */}
      {filas.length > 0 && (
        <div
          style={{
            position: "sticky",
            bottom: 0,
            width: "100%",
            backgroundColor: "#ffffff",
            borderTop: "1px solid #e2e8f0",
            boxShadow: "0 -4px 12px rgba(15, 23, 42, 0.08)",
            borderRadius: "12px 12px 0 0",
            padding: "10px 12px",
            paddingBottom: "calc(10px + env(safe-area-inset-bottom))",
            display: "flex",
            flexDirection: "column",
            gap: "6px",
            zIndex: 10,
          }}
        >
          <div
            style={{
              fontSize: "12px",
              fontWeight: 600,
              color: cambiosSinGuardar > 0 ? "#b45309" : "#64748b",
              textAlign: "center",
            }}
          >
            {cambiosSinGuardar}{" "}
            {cambiosSinGuardar === 1 ? "cambio sin guardar" : "cambios sin guardar"}
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 2fr",
              gap: "8px",
            }}
          >
            <button
              type="button"
              className="btn btn-secondary"
              disabled={guardando || cambiosSinGuardar === 0}
              onClick={handleDescartar}
              style={{ height: "44px", fontSize: "14px", fontWeight: 600 }}
            >
              Descartar
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={guardando || cambiosSinGuardar === 0}
              onClick={handleGuardar}
              style={{ height: "44px", fontSize: "14px", fontWeight: 600 }}
            >
              {guardando ? "Guardando..." : "Guardar"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
