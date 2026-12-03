/**
 * Reportes de una carpeta o de una consulta (`/api/v1/reports`, F7, ADR-0005).
 *
 * - `fetchCaseReport` pide el reporte de una carpeta que la persona puede ver,
 *   en PDF o en HTML interactivo, con lo del caso o con todo el historial de
 *   cada número (`includeAll`).
 * - `fetchLookupReport` pide el de una consulta propia del historial.
 *
 * Los ids van en el **cuerpo** (POST), como el resto del módulo: la URL nunca
 * lleva datos de la consulta. La API responde el archivo con un nombre que no
 * trae el número (`reporte-caso-7-20261202-1530.pdf`).
 *
 * Lo usa `hooks/useDownloads.ts`. No hace: no guarda el archivo (eso es
 * `saveFile`) ni sabe qué lleva el reporte (lo decide el servidor).
 */
import { apiUrl } from '../config/api';
import { type ApiFile, requestFile } from './http';

/** En qué se entrega el reporte. */
export type ReportFormat = 'pdf' | 'html';

/**
 * El reporte de una carpeta.
 *
 * @param caseId La carpeta.
 * @param format `pdf` o `html` (interactivo, con mapa de seguimiento).
 * @param includeAll `true` para todas las consultas de cada número.
 * @returns El archivo y su nombre.
 * @throws {ApiError} `case_not_found` si ya no existe o no se puede ver.
 */
export function fetchCaseReport(
  caseId: number,
  format: ReportFormat,
  includeAll = false,
): Promise<ApiFile> {
  return requestFile(apiUrl('reports/case'), 'POST', { caseId, format, includeAll });
}

/**
 * El reporte de una consulta propia del historial.
 *
 * @param lookupId La consulta.
 * @param format `pdf` o `html`.
 * @returns El archivo y su nombre.
 * @throws {ApiError} `lookup_not_found` si no existe o no es de quien pide.
 */
export function fetchLookupReport(lookupId: number, format: ReportFormat): Promise<ApiFile> {
  return requestFile(apiUrl('reports/lookup'), 'POST', { lookupId, format });
}
