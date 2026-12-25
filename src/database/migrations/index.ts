import { InitialSchema1765900000001 } from './1765900000001-InitialSchema.js';
import { SeedReferenceData1765900000002 } from './1765900000002-SeedReferenceData.js';
import { AddUserTokenVersion1765900000003 } from './1765900000003-AddUserTokenVersion.js';
import { AddStripePaymentMethod1765900000004 } from './1765900000004-AddStripePaymentMethod.js';
import { AddIntegrityConstraints1765900000005 } from './1765900000005-AddIntegrityConstraints.js';

/** Every migration, in order. Registered explicitly so the bundle needs no glob. */
// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
export const ALL_MIGRATIONS: Function[] = [
  InitialSchema1765900000001,
  SeedReferenceData1765900000002,
  AddUserTokenVersion1765900000003,
  AddStripePaymentMethod1765900000004,
  AddIntegrityConstraints1765900000005,
];