import { IdleGate } from '../common/idle-gate/idle-gate';

/**
 * Lets the payment reconciliation rest while no payment, refund or transfer is waiting. Every
 * payment change arms it (through PayAuditService), and so does every status change of something
 * that can be paid online and then cancelled: shop, product and home orders.
 */
export const payReconcileGate = new IdleGate();
