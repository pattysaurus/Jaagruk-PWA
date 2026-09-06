import { EventEmitter } from 'events';

/**
 * Global Event Bus for real-time updates.
 * Acts as a central hub for cross-route communication.
 */
const eventBus = new EventEmitter();

export const emitEvent = (type, data) => {
  eventBus.emit(type, data);
  eventBus.emit('*', { type, data });
};

export const onEvent = (type, callback) => {
  eventBus.on(type, callback);
  return () => eventBus.off(type, callback); // return unsubscribe function
};

export default eventBus;
