// Test-runner guard for this offline matrix. Permit Unix sockets and loopback
// sockets used by the local broker/Docker/test fixtures; deny external hosts.
import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';
import https from 'node:https';
import dgram from 'node:dgram';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { promisify } from 'node:util';

const guardUrl = import.meta.url;
const localHost = host => {
  if (host == null || host === '') return true;
  const value = String(host).toLowerCase().replace(/^\[|\]$/g, '');
  return value === 'localhost' || value === '::1' || value.startsWith('127.')
    || value.startsWith('::ffff:127.');
};
const targetIsLocal = args => {
  const first = args[0];
  if (typeof first === 'string') return first.startsWith('/'); // Unix socket path
  if (typeof first === 'number') {
    const second = args[1];
    if (typeof second === 'string') return localHost(second);
    if (second && typeof second === 'object') return localHost(second.hostname ?? second.host ?? 'localhost');
    return localHost('localhost');
  }
  if (first && typeof first === 'object') {
    if (typeof first.socketPath === 'string') return first.socketPath.startsWith('/');
    if (typeof first.path === 'string' && first.port === undefined) return first.path.startsWith('/');
    return localHost(first.hostname ?? first.host ?? first.address ?? 'localhost');
  }
  return false;
};
const denied = operation => { throw Object.assign(new Error(`Offline network guard denied ${operation}`), { code: 'OFFLINE_NETWORK_DENIED' }); };

const socketConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  if (!targetIsLocal(args)) denied('external TCP socket');
  return socketConnect.apply(this, args);
};
const netConnect = net.connect;
net.connect = function (...args) {
  if (!targetIsLocal(args)) denied('external TCP connection');
  return netConnect.apply(this, args);
};
const netCreateConnection = net.createConnection;
net.createConnection = function (...args) {
  if (!targetIsLocal(args)) denied('external TCP connection');
  return netCreateConnection.apply(this, args);
};
const tlsConnect = tls.connect;
tls.connect = function (...args) {
  if (!targetIsLocal(args)) denied('external TLS connection');
  return tlsConnect.apply(this, args);
};
const requestIsLocal = args => {
  const first = args[0];
  if (typeof first === 'string' || first instanceof URL) {
    try { return localHost(new URL(first).hostname); } catch { return false; }
  }
  return targetIsLocal(args);
};
for (const client of [http, https]) {
  for (const name of ['request', 'get']) {
    const original = client[name];
    client[name] = function (...args) {
      if (!requestIsLocal(args)) denied('external HTTP request');
      return original.apply(this, args);
    };
  }
}
globalThis.fetch = ((original) => async function (input, init) {
  const value = input instanceof Request ? input.url : String(input);
  let host;
  try { host = new URL(value).hostname; } catch { return denied('malformed fetch destination'); }
  if (!localHost(host)) denied('external fetch');
  return original(input, init);
})(globalThis.fetch);
dgram.Socket.prototype.send = function (...args) { return denied('UDP datagram'); };
syncBuiltinESMExports();

// Carry the guard into child processes even when a test supplies a custom env.
const guardImport = `--import=${guardUrl}`;
const withGuard = options => {
  const child = options || {};
  const env = { ...process.env, ...(child.env || {}) };
  // Preserve child-specific offline fixtures/preloads. Keep this guard first
  // so local test stubs can replace fetch while the patched socket/HTTP layers
  // still reject any attempted external connection.
  const tokens = (env.NODE_OPTIONS || '').trim().split(/\s+/).filter(Boolean);
  const rest = tokens.filter(token => token !== guardImport);
  env.NODE_OPTIONS = [guardImport, ...rest].join(' ');
  return { ...child, env };
};
function wrapOptionsFunction(object, name) {
  const original = object[name];
  const guardOptions = args => {
    args = [...args];
    let index = -1;
    for (let i = args.length - 1; i >= 0; i--) {
      if (args[i] && typeof args[i] === 'object' && !Array.isArray(args[i]) && typeof args[i] !== 'function') { index = i; break; }
    }
    if (index >= 0) args[index] = withGuard(args[index]);
    else if (['spawn', 'spawnSync', 'fork'].includes(name)) {
      args.splice(args.length > 1 && Array.isArray(args[1]) ? 2 : 1, 0, withGuard({}));
    } else if (['execFile', 'execFileSync'].includes(name)) {
      args.splice(args.length > 1 && Array.isArray(args[1]) ? 2 : 1, 0, withGuard({}));
    } else {
      args.splice(1, 0, withGuard({}));
    }
    return args;
  };
  const wrapped = function (...args) { return original.apply(this, guardOptions(args)); };
  // Node's exec/execFile expose a custom promisifier that returns
  // { stdout, stderr }. Preserve that contract while placing the offline guard
  // in the child options before the original custom promisifier invokes them.
  if (original[promisify.custom]) {
    Object.defineProperty(wrapped, promisify.custom, {
      configurable: true,
      value: function (...args) {
        return original[promisify.custom].apply(this, guardOptions(args));
      },
    });
  }
  object[name] = wrapped;
}
for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync', 'fork']) {
  if (typeof childProcess[name] === 'function') wrapOptionsFunction(childProcess, name);
}
syncBuiltinESMExports();
