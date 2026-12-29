/**
 * @fileoverview EIA authentication failure shared by all route tools.
 * @module services/eia/api-key-rejected
 */
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';

/** A 403 alone can also mean the edge rejected the request. */
export const apiKeyRejected = {
  reason: 'api_key_rejected',
  code: JsonRpcErrorCode.Forbidden,
  thrownBy: 'service',
  retryable: false,
  when: 'EIA rejected the server’s key with an API_KEY_* error.',
  recovery: 'Contact the operator to check the server’s EIA API key.',
} as const;

/** Operator instructions belong on an actual refusal, including a failed series lookup. */
export const apiKeyRecovery =
  'On a hosted server, contact the operator. If you run the server, check EIA_API_KEY at https://www.eia.gov/opendata/ and restart with a valid key.';
