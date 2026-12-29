import { env } from '../config/env.js';

const drivers = { local: async () => (await import('./local.js')).local, s3: async () => (await import('./s3.js')).s3 };
export const storage = await drivers[env.STORAGE_DRIVER]();

/** Files keep the driver they were written with, so switching to S3 does not break older local videos. */
export const storageFor = async (driver) => (driver === storage.driver ? storage : drivers[driver]());
