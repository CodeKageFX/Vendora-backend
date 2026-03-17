/**
 * Central Event Emitter for the Vendora Platform
 *
 * Provides decoupled event-driven communication between services.
 * Events are emitted from services and handled here (or by subscribers).
 *
 * Events:
 *  - order:created         → notify seller of new order
 *  - order:funds_held      → notify seller to prepare for shipment
 *  - order:shipped         → notify buyer item has shipped
 *  - order:escrow_released → notify seller of payout
 *  - order:disputed        → notify admin and seller of dispute
 *  - order:refunded        → notify buyer of refund
 */
const EventEmitter = require('events');

class VendoraEventEmitter extends EventEmitter {
  constructor() {
    super();
    // Increase listener limit for high-volume events in production
    this.setMaxListeners(20);
  }
}

const eventEmitter = new VendoraEventEmitter();

module.exports = eventEmitter;

