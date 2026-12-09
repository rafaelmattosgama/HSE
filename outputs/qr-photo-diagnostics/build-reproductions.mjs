import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const directory = path.dirname(fileURLToPath(import.meta.url));
const project = path.resolve(directory, '../../ma-hse');
function extendSuite(source, destination, addition) {
  const original = readFileSync(path.join(project, source), 'utf8')
    .replace(/^import .* from "vitest";\r?\n/m, '')
    .replaceAll('from "jsdom"', 'from "../../ma-hse/node_modules/jsdom/lib/api.js"')
    .replaceAll('from "next/server"', 'from "../../ma-hse/node_modules/next/server.js"')
    .replaceAll('from "@prisma/client"', 'from "../../ma-hse/node_modules/@prisma/client/default.js"');
  const closing = original.lastIndexOf('});');
  writeFileSync(path.join(directory, destination), original.slice(0, closing) + addition + original.slice(closing));
}

extendSuite('tests/unit/public-report-route.test.ts', 'route-diagnostic.test.ts', `
  it('diagnostic: repeated report with new photo returns old report without saving photo', async () => {
    mockSubmitDependencies();
    prismaMock.communication.findFirst.mockResolvedValue({ id: 'already-created', attachments: [] });
    const body = new FormData();
    body.set('payload', JSON.stringify(validPayload));
    body.append('photos', new File([new Uint8Array([255, 216, 255, 0])], 'new-photo.jpg', { type: 'image/jpeg' }));
    const response = await POST(new NextRequest('http://localhost/r/maap/report?t=diagnostic', { method: 'POST', body }), routeContext());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, data: { id: 'already-created', attachments: [] } });
    expect(attachmentServiceMock.uploadPublicReportPhotos).not.toHaveBeenCalled();
    expect(communicationServiceMock.CommunicationService.create).not.toHaveBeenCalled();
  });

  it('diagnostic: empty named photo is silently removed before validation', async () => {
    mockSubmitDependencies();
    const body = new FormData();
    body.set('payload', JSON.stringify(validPayload));
    body.append('photos', new File([], 'camera.jpg', { type: 'image/jpeg' }));
    const response = await POST(new NextRequest('http://localhost/r/maap/report?t=diagnostic', { method: 'POST', body }), routeContext());
    expect(response.status).toBe(201);
    expect(attachmentServiceMock.uploadPublicReportPhotos).toHaveBeenCalledWith({ plantCode: 'maap', files: [] });
  });

  it('diagnostic: service error deletes uploaded photos without checking whether creation committed', async () => {
    mockSubmitDependencies();
    const attachments = [{ fileKey: 'diagnostic/photo.jpg', fileName: 'photo.jpg', contentType: 'image/jpeg', size: 4 }];
    attachmentServiceMock.uploadPublicReportPhotos.mockResolvedValue(attachments);
    communicationServiceMock.CommunicationService.create.mockRejectedValue(new Error('audit unavailable after commit'));
    const body = new FormData();
    body.set('payload', JSON.stringify(validPayload));
    body.append('photos', new File([new Uint8Array([255, 216, 255, 0])], 'photo.jpg', { type: 'image/jpeg' }));
    await expect(POST(new NextRequest('http://localhost/r/maap/report?t=diagnostic', { method: 'POST', body }), routeContext())).rejects.toThrow('audit unavailable after commit');
    expect(attachmentServiceMock.deleteUploadedCommunicationAttachments).toHaveBeenCalledWith(attachments);
  });
`);

extendSuite('tests/unit/communication-service.test.ts', 'service-diagnostic.test.ts', `
  it('diagnostic: audit failure rejects public creation after the transaction has completed', async () => {
    let committed = false;
    prismaMock.$transaction.mockImplementation(async (callback) => {
      const result = await callback(prismaMock);
      committed = true;
      return result;
    });
    prismaMock.communication.create.mockResolvedValue({
      id: 'created-before-error', plantId: 'plant-1', type: CommunicationType.UNSAFE_CONDITION,
      status: CommunicationStatus.SUBMITTED, eventDatetime: new Date('2026-05-01T10:00:00Z'),
      targetEmployeeId: null, targetEmployeeNo: null, workstationId: null,
      attachments: [{ fileKey: 'diagnostic/photo.jpg' }],
    });
    auditMock.writeAuditLog.mockImplementation(async () => {
      expect(committed).toBe(true);
      throw new Error('audit unavailable after commit');
    });
    const { createPublicReportCommunicationInput } = await import('@/lib/validation/dtos');
    const payload = createPublicReportCommunicationInput.parse({
      type: 'UNSAFE_CONDITION', eventDatetime: '2026-05-01T10:00:00Z',
      reporterName: 'Diagnostic', description: 'Diagnostic of public photo creation',
      areaId: '11111111-1111-4111-8111-111111111111',
      workstationId: '22222222-2222-4222-8222-222222222222',
      attachments: [{ fileKey: 'diagnostic/photo.jpg', fileName: 'photo.jpg', contentType: 'image/jpeg' }],
    });
    await expect(CommunicationService.create({ plantId: 'plant-1', payload, source: CommunicationSource.TOKEN_REPORT })).rejects.toThrow('audit unavailable after commit');
    expect(committed).toBe(true);
    expect(prismaMock.communication.create).toHaveBeenCalledOnce();
  });
`);

writeFileSync(path.join(directory, 'vitest.config.ts'), `
export default {
  root: ${JSON.stringify(directory)},
  resolve: { alias: { '@': ${JSON.stringify(project)} } },
  test: {
    environment: 'node', globals: true, include: ['*-diagnostic.test.ts'],
    setupFiles: [${JSON.stringify(path.join(project, 'tests/unit/setup.ts'))}],
    testNamePattern: 'diagnostic:',
  },
};
`);
