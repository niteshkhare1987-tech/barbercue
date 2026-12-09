import { Reflector } from '@nestjs/core';
import { Role, VIDEO_STUDIO_PATHS } from '@barbercue/shared';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { VideoStudioController } from './video-studio.controller';

describe('VideoStudioController access', () => {
  const reflector = new Reflector();

  it('is limited to platform admins and co-founders at class level', () => {
    expect(reflector.get(ROLES_KEY, VideoStudioController)).toEqual([Role.PLATFORM_ADMIN, Role.CO_FOUNDER]);
  });

  it('lives under admin/ and has no public route', () => {
    expect(Reflect.getMetadata('path', VideoStudioController)).toBe(VIDEO_STUDIO_PATHS.root);
    expect(VIDEO_STUDIO_PATHS.root.startsWith('admin/')).toBe(true);
    const proto = VideoStudioController.prototype as unknown as Record<string, unknown>;
    for (const name of Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor')) {
      expect(reflector.get('isPublic', proto[name] as () => void)).toBeUndefined();
      // No method widens access with its own @Roles.
      expect(reflector.get(ROLES_KEY, proto[name] as () => void)).toBeUndefined();
    }
  });

  it('never lets salon owners, staff or customers in', () => {
    const allowed = reflector.get<Role[]>(ROLES_KEY, VideoStudioController);
    for (const r of [Role.SALON_OWNER, Role.SALON_STAFF, Role.CUSTOMER, Role.PLATFORM_VIEWER, Role.SALES_ADMIN]) {
      expect(allowed).not.toContain(r);
    }
  });
});
