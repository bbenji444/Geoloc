/**
 * El cliente de `/reports` (F7, ADR-0005): POST con el id en el cuerpo, el
 * archivo con el nombre que sugiere la API y los errores en español.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from './http';
import { fetchCaseReport, fetchLookupReport } from './reports';

function stubFile(status = 200, filename = 'reporte-caso-7-20261202-1530.pdf') {
  const spy = vi.fn<typeof fetch>(() =>
    Promise.resolve(
      status === 200
        ? new Response(new Blob(['%PDF-falso']), {
            status,
            headers: {
              'Content-Type': 'application/pdf',
              'Content-Disposition': `attachment; filename="${filename}"`,
            },
          })
        : new Response(
            JSON.stringify({
              error: { code: 'case_not_found', message: 'No existe esa carpeta.', details: {} },
            }),
            { status, headers: { 'Content-Type': 'application/json' } },
          ),
    ),
  );
  vi.stubGlobal('fetch', spy);
  return spy;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('reportes', () => {
  it('pide el de una carpeta por POST con el id en el cuerpo', async () => {
    const spy = stubFile();

    const file = await fetchCaseReport(7, 'pdf', true);

    const [url, init] = spy.mock.calls[0] ?? [];
    expect(url as string).toMatch(/reports\/case$/);
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual({
      caseId: 7,
      format: 'pdf',
      includeAll: true,
    });
    expect(file.filename).toBe('reporte-caso-7-20261202-1530.pdf');
    expect(await file.blob.text()).toBe('%PDF-falso');
  });

  it('pide el de una consulta', async () => {
    const spy = stubFile(200, 'reporte-consulta-41-20261202-1530.html');

    const file = await fetchLookupReport(41, 'html');

    const [url, init] = spy.mock.calls[0] ?? [];
    expect(url as string).toMatch(/reports\/lookup$/);
    expect(JSON.parse(init?.body as string)).toEqual({ lookupId: 41, format: 'html' });
    expect(file.filename).toBe('reporte-consulta-41-20261202-1530.html');
  });

  it('da el error de la API en español', async () => {
    stubFile(404);

    const failure = fetchCaseReport(999, 'html');

    await expect(failure).rejects.toBeInstanceOf(ApiError);
    await expect(failure).rejects.toMatchObject({
      code: 'case_not_found',
      message: 'No existe esa carpeta.',
    });
  });
});
