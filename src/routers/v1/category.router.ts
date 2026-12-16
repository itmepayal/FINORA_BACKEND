import express from "express";
import {
  createCategoryHandler,
  deleteCategoryHandler,
  listCategoriesHandler,
  updateCategoryHandler,
} from "../../controllers/category.controller";
import { authenticateJwt } from "../../middlewares/auth.middleware";
import {
  validateQueryParams,
  validateRequestBody,
  validateRequestParams,
} from "../../validators";
import { objectIdParamSchema } from "../../validators/account.validator";
import {
  createCategorySchema,
  listCategoriesQuerySchema,
  updateCategorySchema,
} from "../../validators/category.validator";

const categoryRouter = express.Router();

categoryRouter.use(authenticateJwt);

/**
 * @openapi
 * /api/v1/categories:
 *   get:
 *     summary: List system and user-created transaction categories
 *     tags:
 *       - Categories
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: kind
 *         schema:
 *           type: string
 *           enum: [expense, income, transfer, all]
 *     responses:
 *       200:
 *         description: Categories fetched successfully
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
categoryRouter.get(
  "/",
  validateQueryParams(listCategoriesQuerySchema),
  listCategoriesHandler,
);

/**
 * @openapi
 * /api/v1/categories:
 *   post:
 *     summary: Create a custom transaction category
 *     tags:
 *       - Categories
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name]
 *             properties:
 *               name: { type: string, example: Coffee }
 *               icon: { type: string, default: circle-help }
 *               kind: { type: string, enum: [expense, income, transfer, all], default: expense }
 *     responses:
 *       201:
 *         description: Category created
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       409:
 *         description: Duplicate category name
 */
categoryRouter.post(
  "/",
  validateRequestBody(createCategorySchema),
  createCategoryHandler,
);

/**
 * @openapi
 * /api/v1/categories/{id}:
 *   patch:
 *     summary: Update a custom transaction category
 *     tags:
 *       - Categories
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name: { type: string }
 *               icon: { type: string }
 *               kind: { type: string, enum: [expense, income, transfer, all] }
 *     responses:
 *       200:
 *         description: Category updated
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         description: Cannot modify system categories
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
categoryRouter.patch(
  "/:id",
  validateRequestParams(objectIdParamSchema),
  validateRequestBody(updateCategorySchema),
  updateCategoryHandler,
);

/**
 * @openapi
 * /api/v1/categories/{id}:
 *   delete:
 *     summary: Delete a custom transaction category
 *     tags:
 *       - Categories
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Category deleted
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         description: Cannot delete system categories
 *       404:
 *         $ref: '#/components/responses/NotFoundError'
 */
categoryRouter.delete(
  "/:id",
  validateRequestParams(objectIdParamSchema),
  deleteCategoryHandler,
);

export default categoryRouter;
