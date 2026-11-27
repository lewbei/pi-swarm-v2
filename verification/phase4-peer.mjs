// Phase 4 P06 prototype: peer messaging with transport-level authentication.
// Verification artifact, not production code.

import { createHash } from 'node:crypto';

export function payloadDigest(payload) {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export class PeerTransport {
  constructor(snapshot = null) {
    this.identities = new Map(snapshot?.identities ?? []);
    this.mailbox = [...(snapshot?.mailbox ?? [])];
    this.requests = new Map(snapshot?.requests ?? []);
  }

  registerIdentity(agentId, key) {
    this.identities.set(agentId, key);
  }

  send({ from, key, to, kind, payload, requestId = null, blocking = false, waitPolicy = 'any-of' }) {
    if (this.identities.get(from) !== key) throw new Error('peer send rejected: sender not authenticated at transport');
    if (!['QUESTION', 'REPLY', 'NOTICE', 'CHALLENGE', 'HELP', 'CANCEL'].includes(kind)) {
      throw new Error(`peer send rejected: unknown kind ${kind}`);
    }
    const message = Object.freeze({
      id: `msg-${this.mailbox.length + 1}`,
      from, to, kind, payload,
      digest: payloadDigest(payload),
      requestId, blocking, waitPolicy,
    });
    if (requestId && ['QUESTION', 'HELP', 'CHALLENGE'].includes(kind)) {
      this.requests.set(requestId, { from, to, status: 'OPEN', waitPolicy });
    }
    this.mailbox.push(message);
    return message;
  }

  // Message text never grants authority. Only the registered requester can
  // close its own request with a matching reply.
  receive({ message, reader }) {
    const request = message.requestId ? this.requests.get(message.requestId) : null;
    if (request) {
      if (message.kind !== 'REPLY') return { delivered: true, authority: 'none' };
      if (request.to !== reader || message.from !== request.from) {
        return { delivered: true, authority: 'none' };
      }
      if (payloadDigest(message.payload) !== message.digest) {
        return { delivered: false, reason: 'payload digest mismatch' };
      }
      request.status = 'CLOSED';
      return { delivered: true, authority: 'request-reply' };
    }
    return { delivered: true, authority: 'informational' };
  }

  snapshot() {
    return {
      identities: Object.fromEntries(this.identities),
      mailbox: this.mailbox,
      requests: Object.fromEntries(this.requests),
    };
  }
}
