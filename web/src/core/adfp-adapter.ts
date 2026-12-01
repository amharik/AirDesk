import type { ADFPHeader } from '../protocol/adfp';
import type { ControlPayload, DecodedControl } from '../protocol/control';
import type { DecodedInput, InputPayload } from '../protocol/input';
import type { CoreAdfpModule } from './smoke';
import { probeCoreAdfpSupport } from './smoke';

export interface AdfpEnvelopeCoreBridge {
  encode(envelopeJson: string, nowEpochMillis: number): Uint8Array;
  decode(data: Uint8Array, nowEpochMillis: number): string;
}

export function createAdfpCoreBridge(module: unknown): AdfpEnvelopeCoreBridge | null {
  if (!probeCoreAdfpSupport(module)) return null;
  const core = module as CoreAdfpModule;
  return {
    encode: (envelopeJson, nowEpochMillis) => core.coreAdfpEncode(envelopeJson, nowEpochMillis),
    decode: (data, nowEpochMillis) => core.coreAdfpDecode(data, nowEpochMillis)
  };
}

function headerJson(header: ADFPHeader | undefined): Record<string, unknown> {
  if (!header) return {};
  const json: Record<string, unknown> = {
    messageId: header.messageId,
    senderDeviceId: header.senderDeviceId,
    senderRole: header.senderRole
  };
  if (header.correlationId !== undefined) json.correlationId = header.correlationId;
  if (header.idempotencyKey !== undefined) json.idempotencyKey = header.idempotencyKey;
  if (header.expiresAt !== undefined) json.expiresAt = header.expiresAt.toString();
  if (header.cancellationId !== undefined) json.cancellationId = header.cancellationId;
  return json;
}

export function controlEnvelopeJson(payload: ControlPayload, header?: ADFPHeader): string {
  const json: Record<string, unknown> = {
    version: 1,
    type: payload.type,
    sessionId: payload.sessionId,
    generation: payload.generation ?? 0,
    seq: payload.seq ?? 0,
    timestamp: (payload.timestamp ?? BigInt(Date.now())).toString(),
    width: payload.width ?? 0,
    height: payload.height ?? 0
  };
  if (payload.appearance !== undefined) json.appearance = payload.appearance;
  if (payload.message !== undefined) json.message = payload.message;
  if (payload.action !== undefined) json.action = payload.action;
  if (payload.code !== undefined) json.code = payload.code;
  return JSON.stringify({
    header: headerJson(header),
    payloadType: 'ControlMessage',
    payload: json
  });
}

export function inputEnvelopeJson(payload: InputPayload, header?: ADFPHeader): string {
  const json: Record<string, unknown> = {
    version: 1,
    type: payload.type,
    sessionId: payload.sessionId,
    generation: payload.generation ?? 0,
    seq: payload.seq ?? 0,
    timestamp: (payload.timestamp ?? BigInt(Date.now())).toString(),
    x: payload.x ?? 0,
    y: payload.y ?? 0,
    dx: payload.dx ?? 0,
    dy: payload.dy ?? 0,
    button: payload.button ?? 0,
    clickCount: payload.clickCount ?? 0,
    modifiers: payload.modifiers ?? [],
    width: payload.width ?? 0,
    height: payload.height ?? 0
  };
  if (payload.key !== undefined) json.key = payload.key;
  if (payload.code !== undefined) json.code = payload.code;
  if (payload.text !== undefined) json.text = payload.text;
  if (payload.target !== undefined) json.target = payload.target;
  return JSON.stringify({
    header: headerJson(header),
    payloadType: 'InputEvent',
    payload: json
  });
}

interface ParsedEnvelope {
  header?: {
    messageId?: string;
    senderDeviceId?: string;
    senderRole?: number;
    correlationId?: string;
    idempotencyKey?: string;
    expiresAt?: string;
    cancellationId?: string;
  };
  payloadType?: string;
  payload?: Record<string, unknown>;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function decodedHeader(parsed: ParsedEnvelope): ParsedEnvelope['header'] {
  return parsed.header;
}

export function decodedControlFromJson(json: string): Omit<DecodedControl, 'header'> & { header: DecodedControl['header'] } {
  const parsed = JSON.parse(json) as ParsedEnvelope;
  if (parsed.payloadType !== 'ControlMessage' || !parsed.payload) {
    throw new TypeError('not a control message');
  }
  const payload = parsed.payload;
  const raw = decodedHeader(parsed);
  return {
    type: payload.type as DecodedControl['type'],
    sessionId: String(payload.sessionId),
    generation: Number(payload.generation ?? 0),
    seq: Number(payload.seq ?? 0),
    timestamp: BigInt(String(payload.timestamp ?? '0')),
    appearance: optionalString(payload.appearance),
    message: optionalString(payload.message),
    action: optionalString(payload.action),
    width: Number(payload.width ?? 0),
    height: Number(payload.height ?? 0),
    code: optionalString(payload.code),
    header: raw
      ? {
          messageId: String(raw.messageId),
          senderDeviceId: String(raw.senderDeviceId),
          senderRole: Number(raw.senderRole),
          correlationId: raw.correlationId,
          idempotencyKey: raw.idempotencyKey,
          expiresAt: BigInt(String(raw.expiresAt ?? '0')),
          cancellationId: raw.cancellationId
        }
      : null
  };
}

export function decodedInputFromJson(json: string): Omit<DecodedInput, 'header'> & { header: DecodedInput['header'] } {
  const parsed = JSON.parse(json) as ParsedEnvelope;
  if (parsed.payloadType !== 'InputEvent' || !parsed.payload) {
    throw new TypeError('not an input event');
  }
  const payload = parsed.payload;
  const raw = decodedHeader(parsed);
  return {
    type: payload.type as DecodedInput['type'],
    sessionId: String(payload.sessionId),
    generation: Number(payload.generation ?? 0),
    seq: Number(payload.seq ?? 0),
    timestamp: BigInt(String(payload.timestamp ?? '0')),
    x: Number(payload.x ?? 0),
    y: Number(payload.y ?? 0),
    dx: Number(payload.dx ?? 0),
    dy: Number(payload.dy ?? 0),
    button: Number(payload.button ?? 0),
    clickCount: Number(payload.clickCount ?? 0),
    key: optionalString(payload.key),
    code: optionalString(payload.code),
    modifiers: Array.isArray(payload.modifiers) ? payload.modifiers.map(String) : [],
    text: optionalString(payload.text),
    width: Number(payload.width ?? 0),
    height: Number(payload.height ?? 0),
    target: optionalString(payload.target),
    header: raw
      ? {
          messageId: String(raw.messageId),
          senderDeviceId: String(raw.senderDeviceId),
          senderRole: Number(raw.senderRole),
          correlationId: raw.correlationId,
          idempotencyKey: raw.idempotencyKey,
          expiresAt: BigInt(String(raw.expiresAt ?? '0')),
          cancellationId: raw.cancellationId
        }
      : null
  };
}
