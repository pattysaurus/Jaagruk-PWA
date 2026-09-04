import { AuditEvent } from '../models/AuditEvent.js';
import { log } from '../utils/logger.js';

/**
 * Records an administrative action to the audit log.
 * @param {Object} params
 * @param {string} params.actorId - ID of the admin who performed the action
 * @param {string} params.action - Label of the action (e.g., 'status_change', 'user_ban')
 * @param {string} params.targetType - 'Issue', 'User', or 'System'
 * @param {string} params.targetId - ID of the target entity
 * @param {Object} [params.meta] - Additional context (e.g., old value, new value)
 */
export async function recordAudit(params) {
  try {
    await AuditEvent.create({
      actorId: params.actorId,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId,
      meta: params.meta || {},
    });
    log(`Audit recorded: ${params.action} on ${params.targetType}:${params.targetId}`);
  } catch (err) {
    // We log the error but don't throw, because audit logging shouldn't
    // crash a successful admin action.
    console.error('[jaagruk] Audit logging failed:', err.message);
  }
}
