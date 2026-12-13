import { truncate } from '../../util/truncate';
import { HANDLED_ERROR_PROP_STR } from '../../app.constants';
import { isObject } from '../../util/is-object';

const OBJECT_OBJECT_STR = '[object Object]';

// Helper to extract error string from various error shapes
export const getSyncErrorStr = (err: unknown): string => {
  // Handle string errors directly
  if (typeof err === 'string') {
    return truncate(err, 400);
  }

  // Handle null/undefined
  if (err == null) {
    return 'Unknown sync error';
  }

  const errObj = err as {
    [key: string]: unknown;
    message?: unknown;
    response?: { data?: unknown };
    name?: unknown;
    statusText?: unknown;
    toString?: () => unknown;
  };
  const data = errObj.response?.data;
  const dataMessage =
    data !== null && typeof data === 'object'
      ? (data as { message?: unknown }).message
      : undefined;

  // Check for handled error marker first (highest priority)
  if (errObj[HANDLED_ERROR_PROP_STR]) {
    return truncate(String(errObj[HANDLED_ERROR_PROP_STR]), 400);
  }

  // Check message property (standard Error objects)
  if (typeof errObj.message === 'string' && errObj.message) {
    return truncate(errObj.message, 400);
  }

  // Check response.data (Axios-style errors)
  if (typeof data === 'string' && data) {
    return truncate(data, 400);
  }

  // Check response.data.message (nested API error)
  if (typeof dataMessage === 'string') {
    return truncate(dataMessage, 400);
  }

  // Check for name property
  if (typeof errObj.name === 'string' && errObj.name) {
    return truncate(errObj.name, 400);
  }

  // Check for statusText (HTTP errors)
  if (typeof errObj.statusText === 'string' && errObj.statusText) {
    return truncate(errObj.statusText, 400);
  }

  // Try toString() but check for [object Object]
  if (typeof errObj.toString === 'function') {
    try {
      const str = errObj.toString();
      if (typeof str === 'string' && str && str !== OBJECT_OBJECT_STR) {
        return truncate(str, 400);
      }
    } catch {
      // toString() threw - fall through to JSON.stringify
    }
  }

  // Try JSON.stringify as last resort
  if (isObject(err)) {
    try {
      const jsonStr = JSON.stringify(err);
      if (jsonStr && jsonStr !== '{}') {
        return truncate(jsonStr, 400);
      }
    } catch {
      // Circular reference or other JSON error - fall through
    }
  }

  return 'Unknown sync error (unable to extract message)';
};
