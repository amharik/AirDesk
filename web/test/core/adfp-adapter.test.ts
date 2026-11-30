import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  controlEnvelopeJson,
  createAdfpCoreBridge,
  decodedControlFromJson,
  decodedInputFromJson,
  inputEnvelopeJson
} from '../../src/core/adfp-adapter';
import type { ADFPHeader } from '../../src/protocol/adfp';
import { decodeControl, encodeControl } from '../../src/protocol/control';
import { decodeInput, encodeInput } from '../../src/protocol/input';

interface EnvelopeFixture {
  header: Record<string, string | number>;
  nowEpochMillis: string;
  cases: Array<{
    name: string;
    payloadType: 'InputEvent' | 'ControlMessage';
    payload: Record<string, unknown>;
  }>;
}

const fixture: EnvelopeFixture = JSON.parse(
  readFileSync(join(process.cwd(), '..', 'protocol', 'fixtures', 'adfp', 'envelope-v1.json'), 'utf8')
);

const header: ADFPHeader = {
  messageId: String(fixture.header.messageId),
  senderDeviceId: String(fixture.header.senderDeviceId),
  senderRole: Number(fixture.header.senderRole),
  correlationId: String(fixture.header.correlationId),
  idempotencyKey: String(fixture.header.idempotencyKey),
  expiresAt: BigInt(String(fixture.header.expiresAt)),
  cancellationId: String(fixture.header.cancellationId)
};
const now = Number(fixture.nowEpochMillis);
const inputCase = fixture.cases.find((entry) => entry.payloadType === 'InputEvent')!;
const controlCase = fixture.cases.find((entry) => entry.payloadType === 'ControlMessage')!;

function assertMatchesFixture(parsed: Record<string, unknown>, expected: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(expected)) {
    if (value === null) continue;
    expect(parsed[key]).toEqual(value);
  }
}

describe('adfp core adapter', () => {
  it('rejects modules without the envelope exports', () => {
    expect(createAdfpCoreBridge(undefined)).toBeNull();
    expect(createAdfpCoreBridge({})).toBeNull();
    expect(createAdfpCoreBridge({ coreAdfpEncode: () => new Uint8Array() })).toBeNull();
  });

  it('builds the shared fixture envelope JSON from typed payloads', () => {
    const control = JSON.parse(
      controlEnvelopeJson(
        { ...(controlCase.payload as object) } as Parameters<typeof controlEnvelopeJson>[0],
        header
      )
    );
    assertMatchesFixture(control, { header: fixture.header, payloadType: 'ControlMessage' });
    assertMatchesFixture(control.payload as Record<string, unknown>, controlCase.payload);

    const input = JSON.parse(
      inputEnvelopeJson(
        { ...(inputCase.payload as object) } as Parameters<typeof inputEnvelopeJson>[0],
        header
      )
    );
    assertMatchesFixture(input, { header: fixture.header, payloadType: 'InputEvent' });
    assertMatchesFixture(input.payload as Record<string, unknown>, inputCase.payload);
  });

  it('maps the fixture decode JSON back to typed results', () => {
    const decoded = decodedInputFromJson(
      JSON.stringify({ header: fixture.header, payloadType: 'InputEvent', payload: inputCase.payload })
    );
    expect(decoded.timestamp).toBe(BigInt('1700000000123'));
    expect(decoded.modifiers).toEqual(['Shift']);
    expect(decoded.header?.expiresAt).toBe(BigInt('4102444800000'));

    const control = decodedControlFromJson(
      JSON.stringify({ header: fixture.header, payloadType: 'ControlMessage', payload: controlCase.payload })
    );
    expect(control.timestamp).toBe(BigInt('1700000000124'));
    expect(control.message).toBe('connected');
  });

  it('uses the core bridge when encoding and falls back to native on rejection', () => {
    const coreBytes = new Uint8Array([1, 2, 3]);
    const bridge = createAdfpCoreBridge({
      coreAdfpEncode: () => coreBytes,
      coreAdfpDecode: () => {
        throw new Error('unused');
      }
    });
    const payload = { type: 3, sessionId: 'session-1' } as Parameters<typeof encodeControl>[0];

    expect(encodeControl(payload, header, bridge, BigInt(now))).toBe(coreBytes);

    const failing = createAdfpCoreBridge({
      coreAdfpEncode: () => {
        throw new Error('binding rejected');
      },
      coreAdfpDecode: () => ''
    });
    const nativeBytes = encodeControl(payload, header, failing, BigInt(now));
    expect(nativeBytes.length).toBeGreaterThan(8);
    const roundTrip = decodeControl(nativeBytes, BigInt(now));
    expect(roundTrip.sessionId).toBe('session-1');
    expect(roundTrip.message).toBeUndefined();
  });

  it('uses the core bridge when decoding and falls back to native on rejection', () => {
    const nativeBytes = encodeControl({ type: 3, sessionId: 'session-1' }, header, null, BigInt(now));
    const bridge = createAdfpCoreBridge({
      coreAdfpEncode: () => new Uint8Array(),
      coreAdfpDecode: () =>
        JSON.stringify({ header: fixture.header, payloadType: 'ControlMessage', payload: controlCase.payload })
    });

    const decoded = decodeControl(nativeBytes, BigInt(now), bridge);
    expect(decoded.sessionId).toBe('session-1');
    expect(decoded.message).toBe('connected');

    const broken = createAdfpCoreBridge({
      coreAdfpEncode: () => new Uint8Array(),
      coreAdfpDecode: () => 'not-json'
    });
    const native = decodeControl(nativeBytes, BigInt(now), broken);
    expect(native.sessionId).toBe('session-1');
  });

  it('routes input envelopes through the core bridge the same way', () => {
    const coreBytes = new Uint8Array([9, 8, 7]);
    const bridge = createAdfpCoreBridge({
      coreAdfpEncode: () => coreBytes,
      coreAdfpDecode: () => ''
    });
    const payload = { type: 6, sessionId: 'session-1', key: 'a' } as Parameters<typeof encodeInput>[0];

    expect(encodeInput(payload, header, bridge, BigInt(now))).toBe(coreBytes);

    const failing = createAdfpCoreBridge({
      coreAdfpEncode: () => {
        throw new Error('binding rejected');
      },
      coreAdfpDecode: () => ''
    });
    const nativeBytes = encodeInput(payload, header, failing, BigInt(now));
    const roundTrip = decodeInput(nativeBytes, BigInt(now));
    expect(roundTrip.sessionId).toBe('session-1');
    expect(roundTrip.key).toBe('a');
  });
});
