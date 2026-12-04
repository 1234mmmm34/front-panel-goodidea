"use client";

import React, { useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Award, X } from "lucide-react";
import { formatearFechaVisible } from "@/lib/asistencia-utils";
import { fechaLocalSinZona } from "@/services/asistencia.service";
import type {
  AsistenciaAlumno,
  AsistenciaCalificacion,
  CursoAsistenciaDia,
  EntregableAlumnoAsistencia,
} from "@/types/asistencia";

interface Props {
  abierto: boolean;
  curso: CursoAsistenciaDia;
  calificacionesPendientes: AsistenciaCalificacion[];
  onCerrar: () => void;
  onGuardadoLocal: (nuevas: AsistenciaCalificacion[]) => Promise<void> | void;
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
  origEntregables: Map<number, "ENTREGADO" | "PENDIENTE">;
  evTeorica: string;
  evPractica: string;
  evFinal: "APROBADO" | "NO APROBADO" | null;
  entregables: EntregableAlumnoAsistencia[];
}

const suscribirVacio = () => () => {};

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
  for (const ent of f.entregables) {
    const orig = f.origEntregables.get(ent.i_CveAgendaEntregable) || "PENDIENTE";
    if (ent.v_Estatus !== orig) return true;
  }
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

    const mapaPendEnt = pend
      ? new Map(pend.Entregables.map((e) => [e.i_CveAgendaEntregable, e.b_Entregado]))
      : null;

    const entregables: EntregableAlumnoAsistencia[] = (al.entregables ?? []).map(
      (e) => {
        const estatus: "ENTREGADO" | "PENDIENTE" =
          mapaPendEnt && mapaPendEnt.has(e.i_CveAgendaEntregable)
            ? mapaPendEnt.get(e.i_CveAgendaEntregable)
              ? "ENTREGADO"
              : "PENDIENTE"
            : e.v_Estatus;
        return { ...e, v_Estatus: estatus };
      }
    );

    const origEntregables = new Map<number, "ENTREGADO" | "PENDIENTE">(
      entregables.map((e) => [e.i_CveAgendaEntregable, e.v_Estatus])
    );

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
      origEntregables,
      evTeorica: evTeoBase,
      evPractica: evPracBase,
      evFinal: evFinBase,
      entregables,
    });
  }

  return filas;
}

const ModalCalificarCursoInner: React.FC<{
  curso: CursoAsistenciaDia;
  calificacionesPendientes: AsistenciaCalificacion[];
  onCerrar: () => void;
  onGuardadoLocal: (nuevas: AsistenciaCalificacion[]) => Promise<void> | void;
}> = ({ curso, calificacionesPendientes, onCerrar, onGuardadoLocal }) => {
  const [filas, setFilas] = useState<FilaCalificacion[]>(() =>
    construirFilasIniciales(
      curso.sesionEnPuerta.inscritos ?? [],
      calificacionesPendientes
    )
  );
  const [guardando, setGuardando] = useState(false);

  const fechaUltimaSesion = useMemo(() => {
    const sesiones = curso.sesiones ?? [];
    const ultima =
      sesiones.length > 0
        ? sesiones[sesiones.length - 1]
        : curso.sesionEnPuerta;
    return formatearFechaVisible(ultima.d_FechaHoraInicio);
  }, [curso]);

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guardando) return;

    const modificadas = filas.filter(filaHaCambiado);
    if (modificadas.length === 0) {
      onCerrar();
      return;
    }

    setGuardando(true);
    try {
      const fecha = fechaLocalSinZona();
      const lista: AsistenciaCalificacion[] = modificadas.map((f) => ({
        i_CveAlumnoAgenda: f.i_CveAlumnoAgenda,
        i_CveServAgendaDet: curso.i_CveServAgendaDet,
        v_EvTeorica: f.evTeorica.trim() === "" ? null : f.evTeorica.trim(),
        v_EvPractica: f.evPractica.trim() === "" ? null : f.evPractica.trim(),
        v_EvFinal: f.evFinal,
        Entregables: f.entregables.map((ent) => ({
          i_CveAgendaEntregable: ent.i_CveAgendaEntregable,
          b_Entregado: ent.v_Estatus === "ENTREGADO",
        })),
        d_FechaCaptura: fecha,
      }));
      await onGuardadoLocal(lista);
      onCerrar();
    } finally {
      setGuardando(false);
    }
  };

  return createPortal(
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
          maxWidth: "980px",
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
            padding: "16px 24px",
            borderBottom: "1px solid #f1f5f9",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            backgroundColor: "#ffffff",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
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
                flexShrink: 0,
              }}
            >
              <Award size={20} />
            </div>
            <div style={{ minWidth: 0 }}>
              <h3
                style={{
                  fontSize: "16px",
                  fontWeight: 700,
                  color: "#0f172a",
                  margin: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
                title={curso.v_Servicio}
              >
                {curso.v_Servicio}
              </h3>
              <p style={{ fontSize: "12px", color: "#64748b", margin: 0 }}>
                Calificar curso · Última sesión: {fechaUltimaSesion}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn-icon"
            onClick={onCerrar}
            disabled={guardando}
            title="Cerrar"
          >
            <X size={18} />
          </button>
        </div>

        {/* Form / Table */}
        <form
          onSubmit={handleGuardar}
          style={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
            overflow: "hidden",
          }}
        >
          <div style={{ flex: 1, overflow: "auto", padding: "16px 24px" }}>
            {filas.length === 0 ? (
              <div
                style={{
                  padding: "32px 16px",
                  textAlign: "center",
                  color: "#64748b",
                  fontSize: "13px",
                }}
              >
                No hay alumnos inscritos en este curso.
              </div>
            ) : (
              <table
                style={{
                  width: "100%",
                  borderCollapse: "collapse",
                  fontSize: "12px",
                  minWidth: "740px",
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
                    <th style={{ padding: "8px 8px", width: "90px" }}>Nómina</th>
                    <th style={{ padding: "8px 8px", minWidth: "180px" }}>Nombre</th>
                    <th style={{ padding: "8px 8px", width: "95px" }}>Asistió</th>
                    <th style={{ padding: "8px 8px", width: "95px" }}>EV teórica</th>
                    <th style={{ padding: "8px 8px", width: "95px" }}>EV práctica</th>
                    <th style={{ padding: "8px 8px", width: "135px" }}>EV final</th>
                    <th style={{ padding: "8px 8px", minWidth: "180px" }}>Entregables</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((f) => {
                    const asistioBadge =
                      f.b_AsistioCurso === true
                        ? { text: "Sí", bg: "#dcfce7", color: "#15803d" }
                        : f.b_AsistioCurso === false
                        ? { text: "No", bg: "#fee2e2", color: "#b91c1c" }
                        : { text: "Pendiente", bg: "#f1f5f9", color: "#64748b" };

                    return (
                      <tr
                        key={f.i_CveAlumnoAgenda}
                        style={{
                          borderBottom: "1px solid #f1f5f9",
                          opacity: f.deshabilitado ? 0.6 : 1,
                        }}
                      >
                        <td style={{ padding: "10px 8px", verticalAlign: "middle" }}>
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

                        <td style={{ padding: "10px 8px", verticalAlign: "middle" }}>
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

                        <td style={{ padding: "10px 8px", verticalAlign: "middle" }}>
                          <span
                            style={{
                              display: "inline-block",
                              padding: "2px 8px",
                              borderRadius: "999px",
                              fontSize: "11px",
                              fontWeight: 600,
                              backgroundColor: asistioBadge.bg,
                              color: asistioBadge.color,
                            }}
                          >
                            {asistioBadge.text}
                          </span>
                        </td>

                        <td style={{ padding: "10px 8px", verticalAlign: "middle" }}>
                          <input
                            type="text"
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
                              height: "32px",
                              fontSize: "12px",
                              borderRadius: "6px",
                              padding: "4px 8px",
                            }}
                          />
                        </td>

                        <td style={{ padding: "10px 8px", verticalAlign: "middle" }}>
                          <input
                            type="text"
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
                              height: "32px",
                              fontSize: "12px",
                              borderRadius: "6px",
                              padding: "4px 8px",
                            }}
                          />
                        </td>

                        <td style={{ padding: "10px 8px", verticalAlign: "middle" }}>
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
                              height: "32px",
                              fontSize: "12px",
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

                        <td style={{ padding: "10px 8px", verticalAlign: "middle" }}>
                          {f.entregables.length === 0 ? (
                            <span style={{ color: "#94a3b8" }}>—</span>
                          ) : (
                            <div
                              style={{
                                display: "flex",
                                flexWrap: "wrap",
                                gap: "6px",
                              }}
                            >
                              {f.entregables.map((ent) => {
                                const marcado = ent.v_Estatus === "ENTREGADO";
                                return (
                                  <label
                                    key={ent.i_CveAgendaEntregable}
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: "4px",
                                      padding: "3px 7px",
                                      borderRadius: "6px",
                                      border: marcado
                                        ? "1px solid #93c5fd"
                                        : "1px solid #e2e8f0",
                                      backgroundColor: marcado
                                        ? "#eff6ff"
                                        : "#f8fafc",
                                      fontSize: "11px",
                                      cursor: f.deshabilitado
                                        ? "not-allowed"
                                        : "pointer",
                                    }}
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={f.deshabilitado}
                                      checked={marcado}
                                      onChange={() => {
                                        setFilas((prev) =>
                                          prev.map((item) => {
                                            if (
                                              item.i_CveAlumnoAgenda !==
                                              f.i_CveAlumnoAgenda
                                            ) {
                                              return item;
                                            }
                                            return {
                                              ...item,
                                              entregables: item.entregables.map(
                                                (eItem) =>
                                                  eItem.i_CveAgendaEntregable ===
                                                  ent.i_CveAgendaEntregable
                                                    ? {
                                                        ...eItem,
                                                        v_Estatus:
                                                          eItem.v_Estatus ===
                                                          "ENTREGADO"
                                                            ? "PENDIENTE"
                                                            : "ENTREGADO",
                                                      }
                                                    : eItem
                                              ),
                                            };
                                          })
                                        );
                                      }}
                                    />
                                    <span>{ent.v_Entregable}</span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Footer */}
          <div
            style={{
              padding: "14px 24px",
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
              onClick={onCerrar}
              disabled={guardando}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={guardando || filas.length === 0}
            >
              {guardando ? "Guardando..." : "Guardar"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};

export const ModalCalificarCurso: React.FC<Props> = ({
  abierto,
  curso,
  calificacionesPendientes,
  onCerrar,
  onGuardadoLocal,
}) => {
  const mounted = useSyncExternalStore(
    suscribirVacio,
    () => true,
    () => false
  );

  if (!abierto || !mounted) return null;

  return (
    <ModalCalificarCursoInner
      key={curso.i_CveServAgendaDet}
      curso={curso}
      calificacionesPendientes={calificacionesPendientes}
      onCerrar={onCerrar}
      onGuardadoLocal={onGuardadoLocal}
    />
  );
};
