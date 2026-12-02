/**
 * Ficha del equipo por IMEI (`/api/v1/devices`, F7, ADR-0004): marca, modelo,
 * año, características por sección y la foto del teléfono.
 *
 * - `lookUpDevice` manda el IMEI **en el cuerpo**, nunca en la URL
 *   (especificación, sección 8). El servidor solo usa sus primeros 8 dígitos
 *   (el TAC) y responde la ficha guardada o recién armada.
 * - `deviceImageUrl` arma la dirección de la foto por el id de la ficha (no
 *   por IMEI): la sirve nuestra API, así el navegador no habla con Wikimedia.
 * - `parseDevice` revisa la forma de la respuesta.
 *
 * Lo usa `hooks/useDevice.ts`. No hace: no valida el IMEI (el servidor
 * responde 422 `invalid_imei` con el mensaje para la pantalla).
 */
import { apiUrl } from '../config/api';
import { ApiError, badFormat, requestJson } from './http';

/** Una característica: «Pantalla» → «6.9 in, 3120 × 1440». */
export interface DeviceSpecItem {
  label: string;
  value: string;
}

/** Un grupo de características («Cámaras», «Batería»…). */
export interface DeviceSpecSection {
  title: string;
  items: DeviceSpecItem[];
}

/** De dónde salió un dato, con su página si hay una. */
export interface DeviceSource {
  name: string;
  url: string | null;
}

/** Autor y licencia de la foto (Wikimedia Commons lo exige). */
export interface DeviceImageCredit {
  author: string | null;
  license: string | null;
  url: string | null;
}

/** La ficha del equipo tal como la responde la API. */
export interface DeviceProfile {
  /** Los 8 dígitos del TAC; nunca el IMEI completo. */
  tac: string;
  /** Si el TAC está en la lista pública de modelos. */
  found: boolean;
  /** `false` si internet no respondió: solo trae lo de la lista TAC. */
  complete: boolean;
  brand: string | null;
  name: string | null;
  modelCode: string | null;
  year: number | null;
  variant: string | null;
  sections: DeviceSpecSection[];
  sources: DeviceSource[];
  /** Id de la foto guardada; `null` si el modelo no tiene foto. */
  imageId: number | null;
  imageCredit: DeviceImageCredit | null;
  /** Cuándo se armó la ficha (ISO 8601, UTC). */
  fetchedAt: string;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isText(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function parseItem(body: unknown): DeviceSpecItem {
  if (!isObject(body) || typeof body.label !== 'string' || typeof body.value !== 'string') {
    throw badFormat();
  }
  return { label: body.label, value: body.value };
}

function parseSection(body: unknown): DeviceSpecSection {
  if (!isObject(body) || typeof body.title !== 'string' || !Array.isArray(body.items)) {
    throw badFormat();
  }
  return { title: body.title, items: body.items.map(parseItem) };
}

function parseSource(body: unknown): DeviceSource {
  if (!isObject(body) || typeof body.name !== 'string' || !isText(body.url)) throw badFormat();
  return { name: body.name, url: body.url };
}

function parseCredit(body: unknown): DeviceImageCredit | null {
  if (body === null || body === undefined) return null;
  if (!isObject(body)) throw badFormat();
  const { author, license, url } = body;
  if (!isText(author) || !isText(license) || !isText(url)) throw badFormat();
  return { author, license, url };
}

/**
 * Revisa la forma de la ficha del equipo.
 *
 * @throws {ApiError} `bad_format` si falta algo.
 */
export function parseDevice(body: unknown): DeviceProfile {
  if (!isObject(body)) throw badFormat();
  const { tac, found, complete, brand, name, modelCode, year, variant } = body;
  const { sections, sources, imageId, imageCredit, fetchedAt } = body;
  if (typeof tac !== 'string' || typeof found !== 'boolean' || typeof complete !== 'boolean') {
    throw badFormat();
  }
  if (!isText(brand) || !isText(name) || !isText(modelCode) || !isText(variant)) {
    throw badFormat();
  }
  if (year !== null && typeof year !== 'number') throw badFormat();
  if (imageId !== null && typeof imageId !== 'number') throw badFormat();
  if (!Array.isArray(sections) || !Array.isArray(sources) || typeof fetchedAt !== 'string') {
    throw badFormat();
  }
  return {
    tac,
    found,
    complete,
    brand,
    name,
    modelCode,
    year,
    variant,
    sections: sections.map(parseSection),
    sources: sources.map(parseSource),
    imageId,
    imageCredit: parseCredit(imageCredit),
    fetchedAt,
  };
}

/**
 * La ficha del equipo de un IMEI.
 *
 * @param imei El IMEI como viene en la ficha (puede traer espacios o guiones).
 * @param signal Para cancelar si se cierra la ficha.
 * @returns La ficha; `found` es `false` si el modelo no está en la lista.
 * @throws {ApiError} `invalid_imei` (422) si no tiene forma de IMEI,
 *   `device_catalog_unavailable` (503) si la lista de modelos nunca se pudo
 *   bajar, o `network_error`.
 */
export async function lookUpDevice(imei: string, signal?: AbortSignal): Promise<DeviceProfile> {
  const body = await requestJson(apiUrl('devices/lookup'), {
    method: 'POST',
    body: { imei },
    signal,
  });
  return parseDevice(body);
}

/**
 * La dirección de la foto de una ficha, para un `<img>` (la cookie de sesión
 * viaja sola, como en `fetch`).
 *
 * @param imageId El `imageId` de la ficha.
 */
export function deviceImageUrl(imageId: number): string {
  return apiUrl(`devices/images/${String(imageId)}`);
}

/** Si el error dice que el IMEI está mal escrito (no vale la pena reintentar). */
export function isInvalidImei(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'invalid_imei';
}
