-- CreateTable
CREATE TABLE "DevicePairingChallenge" (
    "id" TEXT NOT NULL,
    "challengeCode" TEXT NOT NULL,
    "pollingSecretHash" TEXT NOT NULL,
    "deviceName" TEXT NOT NULL,
    "extensionVersion" TEXT NOT NULL,
    "requestedScopes" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "userId" TEXT,
    "deviceId" TEXT,
    "pendingToken" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "approvedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DevicePairingChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceConnection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'vscode',
    "deviceName" TEXT NOT NULL,
    "extensionVersion" TEXT NOT NULL,
    "credentialHash" TEXT NOT NULL,
    "credentialPrefix" TEXT NOT NULL,
    "scopes" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastConnectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastHeartbeatAt" TIMESTAMP(3),
    "lastSequence" INTEGER NOT NULL DEFAULT 0,
    "currentContext" TEXT,
    "currentContextReason" TEXT,
    "pausedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeviceConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceContextInterval" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "contextState" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3) NOT NULL,
    "windowFocused" BOOLEAN NOT NULL DEFAULT false,
    "isDebugging" BOOLEAN NOT NULL DEFAULT false,
    "isTaskRunning" BOOLEAN NOT NULL DEFAULT false,
    "recentEditCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeviceContextInterval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DevicePairingChallenge_challengeCode_key" ON "DevicePairingChallenge"("challengeCode");

-- CreateIndex
CREATE INDEX "DevicePairingChallenge_status_expiresAt_idx" ON "DevicePairingChallenge"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "DevicePairingChallenge_userId_idx" ON "DevicePairingChallenge"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceConnection_credentialHash_key" ON "DeviceConnection"("credentialHash");

-- CreateIndex
CREATE INDEX "DeviceConnection_userId_status_idx" ON "DeviceConnection"("userId", "status");

-- CreateIndex
CREATE INDEX "DeviceContextInterval_userId_startedAt_endedAt_idx" ON "DeviceContextInterval"("userId", "startedAt", "endedAt");

-- CreateIndex
CREATE INDEX "DeviceContextInterval_deviceId_endedAt_idx" ON "DeviceContextInterval"("deviceId", "endedAt");

-- AddForeignKey
ALTER TABLE "DeviceConnection" ADD CONSTRAINT "DeviceConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceContextInterval" ADD CONSTRAINT "DeviceContextInterval_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceContextInterval" ADD CONSTRAINT "DeviceContextInterval_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "DeviceConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
