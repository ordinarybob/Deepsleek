/** The API-key route follows the official listing only for the built-in catalog on the official endpoint. */
import { expect, it } from 'vitest'
import { resolveAdapterOptions as resolveProtocolOptions } from '@deepseek-ai/dsh-llm-deepseek'
import { Config, plainOptions, resolveAdapterOptions } from '../src/config.ts'

const LISTING = { url: 'https://api.deepseek.com/models', timeoutMs: 5_000, maxAgeMs: 600_000 }
const OFFICIAL = { baseURL: 'https://api.deepseek.com/anthropic' }

it('follows the official listing while the catalog is the built-in one', () => {
  expect(resolveAdapterOptions(OFFICIAL).listing).toEqual(LISTING)
  expect(resolveAdapterOptions(plainOptions(Config(OFFICIAL))).listing).toEqual(LISTING)
  expect(resolveAdapterOptions({ ...OFFICIAL, models: [...resolveProtocolOptions({}).models] }).listing).toEqual(LISTING)
  expect(resolveAdapterOptions({ baseURL: 'https://api.deepseek.com/anthropic/v1', modelsTimeoutMs: 7, modelsMaxAgeMs: 0 }).listing)
    .toEqual({ url: 'https://api.deepseek.com/models', timeoutMs: 7, maxAgeMs: 0 })
})

it.each([
  [{}],
  [{ ...OFFICIAL, models: [{ id: 'custom' }] }],
  [{ ...OFFICIAL, models: [] }],
  [{ baseURL: 'https://gateway.example/anthropic' }],
  [{ baseURL: 'http://api.deepseek.com/anthropic' }],
])('keeps its own catalog for %j', (options) => {
  expect(resolveAdapterOptions(options)).not.toHaveProperty('listing')
})

it.each([
  [{ modelsTimeoutMs: 0 }, /^llm-deepseek-api-key: modelsTimeoutMs must be a positive finite number/],
  [{ modelsMaxAgeMs: 1.5 }, /^llm-deepseek-api-key: modelsMaxAgeMs must be a non-negative safe integer/],
])('rejects %j', (options, message) => {
  expect(() => resolveAdapterOptions({ models: [{ id: 'custom' }], ...options })).toThrow(message)
})
