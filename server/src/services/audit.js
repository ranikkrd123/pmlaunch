import { ActivityLog } from '../models/index.js';

/** ctx is `{ userId, ip }`; pass the transaction so the entry commits or rolls back with the change it describes. */
export const audit = (ctx, action, entityType, entityId, details, transaction) =>
  ActivityLog.create({
    userId: ctx?.userId ?? null, ip: ctx?.ip ?? null, action, entityType,
    entityId: entityId == null ? null : String(entityId), details: details ?? null,
  }, { transaction });
