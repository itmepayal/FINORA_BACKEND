import express, { NextFunction, Request, Response } from "express";
import multer from "multer";
import {
  createImageUploadMiddleware,
  MAX_IMAGE_FILE_SIZE_BYTES,
} from "../../config/cloudinary";
import {
  deleteAttachmentHandler,
  getAttachmentByIdHandler,
  listAttachmentsHandler,
  uploadAttachmentHandler,
} from "../../controllers/attachment.controller";
import { authenticateJwt } from "../../middlewares/auth.middleware";
import { ApiError } from "../../utils/ApiError";
import {
  validateQueryParams,
  validateRequestBody,
  validateRequestParams,
} from "../../validators";
import {
  attachmentIdParamSchema,
  createAttachmentBodySchema,
  listAttachmentsQuerySchema,
} from "../../validators/attachment.validator";

const attachmentRouter = express.Router();
const receiptUpload = createImageUploadMiddleware(MAX_IMAGE_FILE_SIZE_BYTES);

function handleReceiptUploadMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  receiptUpload.single("file")(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return next(
          new ApiError(400, "Image size must not exceed 5 MB", "FILE_TOO_LARGE"),
        );
      }
      return next(new ApiError(400, err.message, "INVALID_UPLOAD"));
    }
    const typed = err as { code?: string; message?: string };
    if (typed.code === "INVALID_FILE_TYPE") {
      return next(
        new ApiError(
          400,
          typed.message || "Unsupported image type",
          "INVALID_FILE_TYPE",
        ),
      );
    }
    return next(err);
  });
}

attachmentRouter.use(authenticateJwt);

/**
 * @openapi
 * /api/v1/attachments:
 *   get:
 *     summary: List paginated transaction attachments and receipt images
 *     tags:
 *       - Attachments
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: transactionId
 *         schema: { type: string }
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
 *     responses:
 *       200:
 *         description: Attachments fetched successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
attachmentRouter.get(
  "/",
  validateQueryParams(listAttachmentsQuerySchema),
  listAttachmentsHandler,
);

/**
 * @openapi
 * /api/v1/attachments/{id}:
 *   get:
 *     summary: Get a single transaction attachment by ID
 *     tags:
 *       - Attachments
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Attachment fetched successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
attachmentRouter.get(
  "/:id",
  validateRequestParams(attachmentIdParamSchema),
  getAttachmentByIdHandler,
);

/**
 * @openapi
 * /api/v1/attachments:
 *   post:
 *     summary: Upload a receipt image attachment for a transaction
 *     tags:
 *       - Attachments
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [transactionId, file]
 *             properties:
 *               transactionId: { type: string }
 *               file:
 *                 type: string
 *                 format: binary
 *     responses:
 *       201:
 *         description: Attachment uploaded successfully
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
attachmentRouter.post(
  "/",
  handleReceiptUploadMiddleware,
  validateRequestBody(createAttachmentBodySchema),
  uploadAttachmentHandler,
);

/**
 * @openapi
 * /api/v1/attachments/{id}:
 *   delete:
 *     summary: Delete a transaction attachment
 *     tags:
 *       - Attachments
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Attachment deleted successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
attachmentRouter.delete(
  "/:id",
  validateRequestParams(attachmentIdParamSchema),
  deleteAttachmentHandler,
);

export default attachmentRouter;
