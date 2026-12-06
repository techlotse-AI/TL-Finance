export const ENVELOPE_FORMAT: string;
export const ENVELOPE_VERSION: number;
export function sealPlatformBackup(snapshot: unknown, secret: string): string;
export function openPlatformBackup(envelopeText: string, secret: string): unknown;
