/**
 * Descargas de reportes (F7, ADR-0005): el de una carpeta de caso o el de una
 * consulta del historial, en PDF o en HTML interactivo.
 *
 * Adaptado de `hooks/useDownloads.ts` del monitor: `saveFile` llega igual
 * (descarga normal del navegador con el nombre que sugiere la API). Lo que
 * cambia: en vez de las descargas de una búsqueda de noticias (PDF, CSV,
 * GeoJSON, imprimir), aquí se pide el reporte de una carpeta o de una
 * consulta, y la API lo genera con POST (`services/reports.ts`).
 *
 * Una descarga a la vez: la que corre se marca como «Generando…».
 *
 * No hace: no decide qué lleva el reporte ni lo guarda en ningún lado del
 * navegador más allá de la descarga.
 */
import { useMutation } from '@tanstack/react-query';

import type { ApiFile } from '../services/http';
import { fetchCaseReport, fetchLookupReport, type ReportFormat } from '../services/reports';

// Tiempo antes de liberar el archivo en memoria: el navegador lo sigue
// leyendo un momento después del clic que inicia la descarga.
const REVOKE_DELAY_MS = 60_000;

const FALLBACK_NAME: Record<ReportFormat, string> = {
  pdf: 'reporte.pdf',
  html: 'reporte.html',
};

/**
 * Guarda un archivo de la API en la computadora (descarga normal del navegador).
 *
 * @param file Contenido y nombre sugerido.
 * @param fallbackName Nombre si la API no sugirió uno.
 */
export function saveFile(file: ApiFile, fallbackName: string): void {
  const url = URL.createObjectURL(file.blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.filename ?? fallbackName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, REVOKE_DELAY_MS);
}

/** De qué se pide el reporte. */
export type ReportTarget =
  { kind: 'case'; caseId: number; includeAll: boolean } | { kind: 'lookup'; lookupId: number };

async function run(target: ReportTarget, format: ReportFormat): Promise<void> {
  const file =
    target.kind === 'case'
      ? await fetchCaseReport(target.caseId, format, target.includeAll)
      : await fetchLookupReport(target.lookupId, format);
  saveFile(file, FALLBACK_NAME[format]);
}

/**
 * Descarga el reporte de una carpeta o de una consulta.
 *
 * @returns `start(target, format)` para iniciar una descarga, qué formato
 *   corre ahora, el último error (mensaje de la API en español) y si ya
 *   terminó bien la última.
 */
export function useReportDownload() {
  const mutation = useMutation({
    mutationFn: ({ target, format }: { target: ReportTarget; format: ReportFormat }) =>
      run(target, format),
  });
  return {
    start(target: ReportTarget, format: ReportFormat) {
      if (mutation.isPending) return;
      mutation.mutate({ target, format });
    },
    running: mutation.isPending ? mutation.variables.format : null,
    error: mutation.error,
    done: mutation.isSuccess ? mutation.variables.format : null,
  };
}
