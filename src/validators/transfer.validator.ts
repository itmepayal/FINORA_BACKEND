import { z } from "zod";

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

export const createTransferSchema = z
  .object({
    fromAccountId: z.string().regex(objectIdRegex, "Invalid source account ID"),
    toAccountId: z.string().regex(objectIdRegex, "Invalid destination account ID"),
    amount: z.coerce
      .number()
      .positive("Transfer amount must be greater than 0")
      .finite()
      .refine((v) => Math.round(v * 100) === Number((v * 100).toFixed(6)), {
        message: "Amount can have at most 2 decimal places",
      }),
    date: z.coerce.date().optional(),
    note: z.string().trim().max(200, "Note must not exceed 200 characters").optional(),
  })
  .refine(
    (data) => !data.date || data.date.getTime() <= Date.now() + 60_000,
    {
      message: "Transfer date cannot be in the future",
      path: ["date"],
    },
  );

export type CreateTransferInput = z.infer<typeof createTransferSchema>;
