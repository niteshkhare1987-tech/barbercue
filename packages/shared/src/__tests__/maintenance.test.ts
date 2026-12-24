import { isBackendMaintenanceResponse } from '../maintenance';

describe('isBackendMaintenanceResponse', () => {
  it('treats gateway errors and Railway "Application not found" as maintenance', () => {
    expect(isBackendMaintenanceResponse(502, '')).toBe(true);
    expect(isBackendMaintenanceResponse(503, null)).toBe(true);
    expect(isBackendMaintenanceResponse(504, undefined)).toBe(true);
    expect(isBackendMaintenanceResponse(404, '{"status":"error","code":404,"message":"Application not found"}')).toBe(true);
  });
  it('leaves one unavailable feature to its own page', () => {
    expect(isBackendMaintenanceResponse(503, '{"error":{"code":"SERVICE_UNAVAILABLE","message":"Photo uploads are not available yet"}}')).toBe(false);
    expect(isBackendMaintenanceResponse(502, '{"error":{"code":"AI_FAILED","message":"Please try again"}}')).toBe(false);
    expect(isBackendMaintenanceResponse(503, '<html>error</html>')).toBe(true);
    expect(isBackendMaintenanceResponse(502, '{"status":"error","code":502,"message":"Application failed to respond"}')).toBe(true);
  });
  it('never flags real API answers', () => {
    expect(isBackendMaintenanceResponse(404, '{"error":{"code":"NOT_FOUND","message":"Salon not found"}}')).toBe(false);
    expect(isBackendMaintenanceResponse(500, 'x')).toBe(false);
    expect(isBackendMaintenanceResponse(401, '')).toBe(false);
    expect(isBackendMaintenanceResponse(200, 'Application not found')).toBe(false);
  });
});
