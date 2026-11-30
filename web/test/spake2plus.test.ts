import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SPAKE2PLUS_P256_M,
  SPAKE2PLUS_P256_N,
  Spake2PlusError,
  Spake2PlusSession,
  assertSpake2PlusConfirmation,
  bytesToHex,
  canonicalSpake2PlusPasswordMaterial,
  computeSpake2PlusRegistrationRecord,
  computeSpake2PlusTranscript,
  createSpake2PlusPasswordRegistration,
  createSpake2PlusPasswordSalt,
  deriveSpake2PlusPasswordScalars,
  hexToBytes,
  spake2PlusProverFinish,
  spake2PlusProverInit,
  spake2PlusVerifierFinish
} from '../src/identity';

interface Spake2PlusVector {
  readonly context: string;
  readonly idProver: string;
  readonly idVerifier: string;
  readonly w0: string;
  readonly w1: string;
  readonly L: string;
  readonly x: string;
  readonly y: string;
  readonly shareP: string;
  readonly shareV: string;
  readonly Z: string;
  readonly V: string;
  readonly TT: string;
  readonly K_main: string;
  readonly K_confirmP: string;
  readonly K_confirmV: string;
  readonly K_shared: string;
  readonly confirmP: string;
  readonly confirmV: string;
}

const VECTOR = JSON.parse(
  readFileSync(
    join(process.cwd(), '..', 'protocol', 'fixtures', 'spake2plus-p256-rfc9383.json'),
    'utf8'
  )
) as Spake2PlusVector;

function vectorInput(hex: string): Uint8Array {
  return hexToBytes(hex);
}

function expectSpake2PlusError(fn: () => unknown, code: Spake2PlusError['code']): void {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(Spake2PlusError);
    expect((error as Spake2PlusError).code).toBe(code);
    return;
  }
  throw new Error(`expected Spake2PlusError with code ${code}`);
}

const proverFinishInput = {
  w0: vectorInput(VECTOR.w0),
  w1: vectorInput(VECTOR.w1),
  x: vectorInput(VECTOR.x),
  shareV: vectorInput(VECTOR.shareV),
  context: VECTOR.context,
  idProver: VECTOR.idProver,
  idVerifier: VECTOR.idVerifier
};

const verifierFinishInput = {
  w0: vectorInput(VECTOR.w0),
  L: vectorInput(VECTOR.L),
  shareP: vectorInput(VECTOR.shareP),
  context: VECTOR.context,
  idProver: VECTOR.idProver,
  idVerifier: VECTOR.idVerifier,
  y: vectorInput(VECTOR.y)
};

describe('SPAKE2+-P256-SHA256-HKDF-SHA256-HMAC-SHA256 RFC 9383 vector', () => {
  it('uses the RFC compressed M and N points', () => {
    expect(bytesToHex(SPAKE2PLUS_P256_M)).toBe(
      '02886e2f97ace46e55ba9dd7242579f2993b64e16ef3dcab95afd497333d8fa12f'
    );
    expect(bytesToHex(SPAKE2PLUS_P256_N)).toBe(
      '03d8bbd6c639c62937b04d997f38c3770719c629d7014d49a24b4f98baa1292b49'
    );
  });

  it('derives the registration record L = w1*P', () => {
    expect(computeSpake2PlusRegistrationRecord(vectorInput(VECTOR.w1))).toEqual(
      vectorInput(VECTOR.L)
    );
  });

  it('computes ProverInit shareP = x*P + w0*M', () => {
    const init = spake2PlusProverInit({
      w0: vectorInput(VECTOR.w0),
      x: vectorInput(VECTOR.x)
    });
    expect(bytesToHex(init.shareP)).toBe(VECTOR.shareP);
  });

  it('reproduces shareV, Z, V, TT, keys, and confirmations from both roles', async () => {
    const prover = await spake2PlusProverFinish(proverFinishInput);
    const verifier = await spake2PlusVerifierFinish(verifierFinishInput);

    expect(bytesToHex(prover.shareP)).toBe(VECTOR.shareP);
    expect(bytesToHex(prover.shareV)).toBe(VECTOR.shareV);
    expect(bytesToHex(prover.z)).toBe(VECTOR.Z);
    expect(bytesToHex(prover.v)).toBe(VECTOR.V);
    expect(bytesToHex(prover.transcript)).toBe(VECTOR.TT);

    expect(bytesToHex(verifier.shareP)).toBe(VECTOR.shareP);
    expect(bytesToHex(verifier.shareV)).toBe(VECTOR.shareV);
    expect(bytesToHex(verifier.z)).toBe(VECTOR.Z);
    expect(bytesToHex(verifier.v)).toBe(VECTOR.V);
    expect(bytesToHex(verifier.transcript)).toBe(VECTOR.TT);

    expect(bytesToHex(prover.keys.kMain)).toBe(VECTOR.K_main);
    expect(bytesToHex(prover.keys.kConfirmP)).toBe(VECTOR.K_confirmP);
    expect(bytesToHex(prover.keys.kConfirmV)).toBe(VECTOR.K_confirmV);
    expect(bytesToHex(prover.keys.kShared)).toBe(VECTOR.K_shared);

    expect(bytesToHex(prover.confirmation)).toBe(VECTOR.confirmP);
    expect(bytesToHex(prover.expectedConfirmation)).toBe(VECTOR.confirmV);
    expect(bytesToHex(verifier.confirmation)).toBe(VECTOR.confirmV);
    expect(bytesToHex(verifier.expectedConfirmation)).toBe(VECTOR.confirmP);
  });

  it('derives identical keys and accepts each role confirmation', async () => {
    const prover = await spake2PlusProverFinish(proverFinishInput);
    const verifier = await spake2PlusVerifierFinish(verifierFinishInput);

    expect(prover.keys).toEqual(verifier.keys);
    expect(() =>
      assertSpake2PlusConfirmation(
        prover.expectedConfirmation,
        verifier.confirmation
      )
    ).not.toThrow();
    expect(() =>
      assertSpake2PlusConfirmation(
        verifier.expectedConfirmation,
        prover.confirmation
      )
    ).not.toThrow();
  });

  it('matches the transcript helper against the RFC TT', () => {
    expect(
      bytesToHex(
        computeSpake2PlusTranscript({
          context: VECTOR.context,
          idProver: VECTOR.idProver,
          idVerifier: VECTOR.idVerifier,
          shareP: vectorInput(VECTOR.shareP),
          shareV: vectorInput(VECTOR.shareV),
          z: vectorInput(VECTOR.Z),
          v: vectorInput(VECTOR.V),
          w0: vectorInput(VECTOR.w0)
        })
      )
    ).toBe(VECTOR.TT);
  });

  it('fails closed on a tampered confirmation', async () => {
    const prover = await spake2PlusProverFinish(proverFinishInput);
    const verifier = await spake2PlusVerifierFinish(verifierFinishInput);
    const tampered = new Uint8Array(verifier.confirmation);
    tampered[0] = (tampered[0] ?? 0) ^ 0x01;

    expectSpake2PlusError(
      () =>
        assertSpake2PlusConfirmation(
          prover.expectedConfirmation,
          tampered
        ),
      'confirmation-mismatch'
    );
  });

  it('fails closed on malformed, off-curve, and identity points', async () => {
    const offCurve = new Uint8Array(65);
    offCurve[0] = 0x04;

    await expect(
      spake2PlusProverFinish({
        ...proverFinishInput,
        shareV: offCurve
      })
    ).rejects.toMatchObject({ code: 'invalid-point' });

    await expect(
      spake2PlusProverFinish({
        ...proverFinishInput,
        shareV: vectorInput(VECTOR.shareV).slice(0, 64)
      })
    ).rejects.toMatchObject({ code: 'invalid-length' });

    await expect(
      spake2PlusVerifierFinish({
        ...verifierFinishInput,
        shareP: new Uint8Array(0)
      })
    ).rejects.toMatchObject({ code: 'invalid-length' });

    const identity = new Uint8Array([0x00]);
    await expect(
      spake2PlusVerifierFinish({
        ...verifierFinishInput,
        shareP: identity
      })
    ).rejects.toMatchObject({ code: 'identity-point' });
  });

  it('rejects out-of-range ephemeral scalars', () => {
    expectSpake2PlusError(
      () => spake2PlusProverInit({ w0: vectorInput(VECTOR.w0), x: new Uint8Array(32) }),
      'invalid-scalar'
    );
    expectSpake2PlusError(
      () => spake2PlusProverInit({ w0: vectorInput(VECTOR.w0), x: new Uint8Array(32).fill(0xff) }),
      'invalid-scalar'
    );
  });

  it('rejects non-canonical or zero registration scalars', () => {
    const order = hexToBytes(
      'ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'
    );
    expectSpake2PlusError(
      () => spake2PlusProverInit({ w0: order, x: vectorInput(VECTOR.x) }),
      'invalid-scalar'
    );
    expectSpake2PlusError(
      () => computeSpake2PlusRegistrationRecord(order),
      'invalid-scalar'
    );
    expectSpake2PlusError(
      () => computeSpake2PlusRegistrationRecord(new Uint8Array(32)),
      'invalid-scalar'
    );
  });
});

function makeSession(role: 'prover' | 'verifier'): Spake2PlusSession {
  return new Spake2PlusSession({
    role,
    context: VECTOR.context,
    idProver: VECTOR.idProver,
    idVerifier: VECTOR.idVerifier,
    w0: vectorInput(VECTOR.w0),
    ...(role === 'prover'
      ? { w1: vectorInput(VECTOR.w1), x: vectorInput(VECTOR.x) }
      : { L: vectorInput(VECTOR.L), y: vectorInput(VECTOR.y) })
  });
}

describe('SPAKE2+ interactive session', () => {
  it('completes the prover/verifier round trip with matching evidence and keys', async () => {
    const prover = makeSession('prover');
    const verifier = makeSession('verifier');

    const shareP = prover.proverStart();
    expect(bytesToHex(shareP)).toBe(VECTOR.shareP);

    const response = await verifier.verifierRespond(shareP);
    expect(bytesToHex(response.share)).toBe(VECTOR.shareV);
    expect(bytesToHex(response.confirmation)).toBe(VECTOR.confirmV);

    const proverResult = await prover.proverFinish(
      response.share,
      response.confirmation
    );
    expect(bytesToHex(proverResult.confirmation)).toBe(VECTOR.confirmP);
    expect(bytesToHex(proverResult.transcript)).toBe(VECTOR.TT);
    expect(bytesToHex(proverResult.keys.kShared)).toBe(VECTOR.K_shared);

    const verifierResult = await verifier.verifierFinish(
      proverResult.confirmation
    );
    expect(verifierResult.exchange).toEqual(proverResult.exchange);
    expect(verifierResult.keys).toEqual(proverResult.keys);
    expect(verifierResult.transcript).toEqual(proverResult.transcript);
  });

  it('fails closed on a tampered verifier confirmation', async () => {
    const prover = makeSession('prover');
    const verifier = makeSession('verifier');
    const response = await verifier.verifierRespond(prover.proverStart());
    const tampered = new Uint8Array(response.confirmation);
    tampered[0] = (tampered[0] ?? 0) ^ 0x01;

    await expect(
      prover.proverFinish(response.share, tampered)
    ).rejects.toMatchObject({ code: 'confirmation-mismatch' });
  });

  it('rejects out-of-order and wrong-role operations', async () => {
    const prover = makeSession('prover');
    const verifier = makeSession('verifier');

    await expect(
      prover.verifierRespond(new Uint8Array([0x00]))
    ).rejects.toMatchObject({ code: 'invalid-state' });
    await expect(
      prover.proverFinish(vectorInput(VECTOR.shareV), vectorInput(VECTOR.confirmV))
    ).rejects.toMatchObject({ code: 'invalid-state' });

    const response = await verifier.verifierRespond(prover.proverStart());
    await expect(verifier.verifierRespond(response.share)).rejects.toMatchObject({
      code: 'invalid-state'
    });
    await expect(
      verifier.verifierFinish(vectorInput(VECTOR.confirmP))
    ).resolves.toMatchObject({});
    await expect(
      verifier.verifierFinish(vectorInput(VECTOR.confirmP))
    ).rejects.toMatchObject({ code: 'invalid-state' });
  });
});

describe('SPAKE2+ password PBKDF', () => {
  const salt = hexToBytes(
    '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f'
  );
  const input = {
    password: 'correct horse battery staple',
    salt,
    idProver: 'client',
    idVerifier: 'server'
  } as const;

  it('builds the RFC 9383 length-prefixed password material', () => {
    expect(
      bytesToHex(
        canonicalSpake2PlusPasswordMaterial({
          password: '123456',
          salt,
          idProver: 'client',
          idVerifier: 'server'
        })
      )
    ).toBe(
      '0600000000000000313233343536' +
        '0600000000000000636c69656e74' +
        '0600000000000000736572766572'
    );
  });

  it('derives deterministic P-256 scalars and a registration record', async () => {
    const first = await createSpake2PlusPasswordRegistration(input);
    const second = await createSpake2PlusPasswordRegistration(input);

    expect(bytesToHex(first.w0)).toBe(bytesToHex(second.w0));
    expect(bytesToHex(first.w1)).toBe(bytesToHex(second.w1));
    expect(bytesToHex(first.w0)).toBe(
      'b0ed4ba1a99c347e760babddd3847a9bbec14679eff683f533b4b30c6f51d942'
    );
    expect(bytesToHex(first.w1)).toBe(
      '2617ed2ba8d280416fdf1a179ec1a6a103cf1309867dfeb90153bf88c7b26acd'
    );
    expect(first.w0).toHaveLength(32);
    expect(first.w1).toHaveLength(32);
    expect(first.L).toEqual(computeSpake2PlusRegistrationRecord(first.w1));
    expect(first.salt).toEqual(salt);
    expect(createSpake2PlusPasswordSalt()).toHaveLength(32);
    expect(first.profile).toMatchObject({ name: 'scrypt', N: 32768, r: 8, p: 1, dkLen: 80 });
  });

  it('binds the derived scalars to password, salt and identities', async () => {
    const baseline = await deriveSpake2PlusPasswordScalars(input);
    const changedPassword = await deriveSpake2PlusPasswordScalars({
      ...input,
      password: 'correct horse battery staple!'
    });
    const changedSalt = await deriveSpake2PlusPasswordScalars({
      ...input,
      salt: new Uint8Array(32).fill(7)
    });
    const changedIdentity = await deriveSpake2PlusPasswordScalars({
      ...input,
      idVerifier: 'server-2'
    });

    expect(bytesToHex(changedPassword.w0)).not.toBe(bytesToHex(baseline.w0));
    expect(bytesToHex(changedSalt.w1)).not.toBe(bytesToHex(baseline.w1));
    expect(bytesToHex(changedIdentity.w0)).not.toBe(bytesToHex(baseline.w0));
  });

  it('feeds an interactive session from password-derived registration', async () => {
    const registration = await createSpake2PlusPasswordRegistration(input);
    const prover = new Spake2PlusSession({
      role: 'prover',
      context: 'AD-PAIR-1',
      idProver: 'client',
      idVerifier: 'server',
      w0: registration.w0,
      w1: registration.w1
    });
    const verifier = new Spake2PlusSession({
      role: 'verifier',
      context: 'AD-PAIR-1',
      idProver: 'client',
      idVerifier: 'server',
      w0: registration.w0,
      L: registration.L
    });

    const response = await verifier.verifierRespond(prover.proverStart());
    const proverResult = await prover.proverFinish(response.share, response.confirmation);
    const verifierResult = await verifier.verifierFinish(proverResult.confirmation);

    expect(verifierResult.exchange).toEqual(proverResult.exchange);
  });

  it('rejects empty passwords and invalid salt lengths', async () => {
    await expect(
      deriveSpake2PlusPasswordScalars({ password: '', salt })
    ).rejects.toMatchObject({ code: 'invalid-input' });
    await expect(
      deriveSpake2PlusPasswordScalars({
        password: 'short',
        salt: new Uint8Array(15)
      })
    ).rejects.toMatchObject({ code: 'invalid-length' });
  });
});
