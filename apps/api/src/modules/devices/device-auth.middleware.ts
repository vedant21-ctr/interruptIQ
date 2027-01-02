import crypto from 'crypto';
import { FastifyReply, FastifyRequest } from 'fastify';
import { DeviceScope } from '@interrupt-iq/shared';
import { ForbiddenError, UnauthorizedError } from '../../errors/app-error';

export interface AuthenticatedDevice {
  id: string;
  userId: string;
  deviceName: string;
  extensionVersion: string;
  scopes: string[];
  status: string;
  lastSequence: number;
}

declare module 'fastify' {
  interface FastifyRequest {
    device?: AuthenticatedDevice;
  }
}

export function hashDeviceCredential(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function authenticateDevice(requiredScope?: DeviceScope) {
  return async function deviceAuthPreHandler(request: FastifyRequest, _reply: FastifyReply) {
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing device Bearer credential');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token.startsWith('iiq_dev_') || token.length < 24) {
      throw new UnauthorizedError('Invalid device credential format');
    }

    const credentialHash = hashDeviceCredential(token);
    const device = await request.server.prisma.deviceConnection.findUnique({
      where: { credentialHash },
      include: {
        user: {
          select: { id: true, deletedAt: true },
        },
      },
    });

    if (!device || !device.user || device.user.deletedAt) {
      throw new UnauthorizedError('Device credential not recognized or account deleted');
    }

    if (device.revokedAt || device.status.toUpperCase() === 'REVOKED') {
      throw new UnauthorizedError('Device credential has been revoked');
    }

    if (device.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedError('Device credential has expired; please reconnect VS Code');
    }

    if (requiredScope && !device.scopes.includes(requiredScope)) {
      throw new ForbiddenError(`Device credential lacks required scope: ${requiredScope}`);
    }

    request.device = {
      id: device.id,
      userId: device.userId,
      deviceName: device.deviceName,
      extensionVersion: device.extensionVersion,
      scopes: device.scopes,
      status: device.status,
      lastSequence: device.lastSequence,
    };
  };
}
