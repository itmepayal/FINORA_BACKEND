import { z } from "zod";

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

export const wealthIdParamSchema = z.object({
  id: z.string().regex(objectIdRegex, "id must be a valid ObjectId"),
});

export const createWealthItemSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  assetType: z.string().trim().min(1, "Type is required").max(40),
  value: z.coerce
    .number()
    .finite()
    .min(0, "Value must be greater than or equal to 0"),
  valuedAt: z.string().datetime().optional(),
  accountId: z
    .string()
    .regex(objectIdRegex, "accountId must be a valid ObjectId")
    .nullable()
    .optional(),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter ISO code")
    .optional(),
  quantity: z.coerce
    .number()
    .finite()
    .positive("Quantity must be greater than 0")
    .optional(),
  costBasis: z.coerce
    .number()
    .finite()
    .min(0, "Cost basis must be greater than or equal to 0")
    .optional(),
  purchasedAt: z.string().datetime().optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

export const updateWealthItemSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    assetType: z.string().trim().min(1).max(40).optional(),
    value: z.coerce.number().finite().min(0).optional(),
    valuedAt: z.string().datetime().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update",
  });

export const createLiabilitySchema = z.object({
  type: z.enum(["credit_card", "loan"]).default("credit_card"),
  name: z.string().trim().min(1, "Name is required").max(80),
  liabilityType: z.string().trim().min(1, "Liability type is required").max(40),
  balance: z.coerce
    .number()
    .finite()
    .min(0, "Balance must be greater than or equal to 0"),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter ISO code")
    .optional(),
  emi: z.coerce.number().finite().min(0).optional(),
  minDue: z.coerce.number().finite().min(0).optional(),
  interestRatePct: z.coerce.number().finite().min(0).max(100).optional(),
  termMonths: z.coerce.number().int().min(1).max(600).optional(),
  lender: z.string().trim().max(80).optional(),
  dueDate: z.string().datetime().optional(),
  disbursedAt: z.string().datetime().optional(),
  linkedAccountId: z
    .string()
    .regex(objectIdRegex, "linkedAccountId must be a valid ObjectId")
    .optional(),
  disburseToAccountId: z
    .string()
    .regex(objectIdRegex, "disburseToAccountId must be a valid ObjectId")
    .nullable()
    .optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

export const updateLiabilitySchema = z
  .object({
    type: z.enum(["credit_card", "loan"]).optional(),
    name: z.string().trim().min(1).max(80).optional(),
    liabilityType: z.string().trim().min(1).max(40).optional(),
    balance: z.coerce.number().finite().min(0).optional(),
    emi: z.coerce.number().finite().min(0).nullable().optional(),
    minDue: z.coerce.number().finite().min(0).nullable().optional(),
    dueDate: z.string().datetime().nullable().optional(),
    linkedAccountId: z
      .string()
      .regex(objectIdRegex, "linkedAccountId must be a valid ObjectId")
      .nullable()
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update",
  });

export const sellInvestmentSchema = z.object({
  accountId: z
    .string()
    .regex(objectIdRegex, "accountId must be a valid ObjectId"),
  proceeds: z.coerce
    .number()
    .finite()
    .min(0, "Proceeds must be greater than or equal to 0"),
  quantity: z.coerce
    .number()
    .finite()
    .positive("Quantity must be greater than 0")
    .optional(),
  soldAt: z.string().datetime().optional(),
  note: z.string().trim().max(200).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

export const disposeAssetSchema = z.object({
  accountId: z
    .string()
    .regex(objectIdRegex, "accountId must be a valid ObjectId")
    .nullable()
    .optional(),
  proceeds: z.coerce
    .number()
    .finite()
    .min(0, "Proceeds must be greater than or equal to 0")
    .default(0),
  disposedAt: z.string().datetime().optional(),
  note: z.string().trim().max(200).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

export const repayLiabilitySchema = z
  .object({
    accountId: z
      .string()
      .regex(objectIdRegex, "accountId must be a valid ObjectId"),
    principal: z.coerce
      .number()
      .finite()
      .min(0, "Principal must be >= 0")
      .default(0),
    interest: z.coerce
      .number()
      .finite()
      .min(0, "Interest must be >= 0")
      .default(0),
    fee: z.coerce
      .number()
      .finite()
      .min(0, "Fee must be >= 0")
      .default(0),
    paidAt: z.string().datetime().optional(),
    note: z.string().trim().max(200).optional(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .refine((d) => d.principal + d.interest + d.fee > 0, {
    message: "Total repayment amount (principal + interest + fee) must be greater than 0",
  });

export type CreateWealthItemInput = z.infer<typeof createWealthItemSchema>;
export type UpdateWealthItemInput = z.infer<typeof updateWealthItemSchema>;
export type SellInvestmentInput = z.infer<typeof sellInvestmentSchema>;
export type DisposeAssetInput = z.infer<typeof disposeAssetSchema>;
export type CreateLiabilityInput = z.infer<typeof createLiabilitySchema>;
export type UpdateLiabilityInput = z.infer<typeof updateLiabilitySchema>;
export type RepayLiabilityInput = z.infer<typeof repayLiabilitySchema>;
