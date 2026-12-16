import express from 'express';
import { healthCheckHandler } from '../controllers/health.controller';

const healthRouter = express.Router();

/**
 * @openapi
 * /api/v1/health:
 *   get:
 *     summary: Centralized Finora API health check
 *     description: Reports Express API liveness, uptime, environment, and dependency status for MongoDB, Redis, Firebase Admin, and Cloudinary.
 *     tags:
 *       - Health
 *     security: []
 *     parameters:
 *       - in: query
 *         name: verify
 *         schema:
 *           type: boolean
 *         required: false
 *         description: When true, performs a live Cloudinary ping check in addition to configuration status.
 *     responses:
 *       200:
 *         description: All required services (API, MongoDB, Redis, Firebase) are healthy.
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       $ref: '#/components/schemas/HealthData'
 *             example:
 *               success: true
 *               message: Finora API health status
 *               data:
 *                 status: healthy
 *                 uptime: 120
 *                 timestamp: '2026-12-15T10:00:00.000Z'
 *                 environment: development
 *                 services:
 *                   api:
 *                     status: healthy
 *                   mongodb:
 *                     status: connected
 *                     pingOk: true
 *                   redis:
 *                     status: connected
 *                     pingOk: true
 *                     latencyMs: 39
 *                   firebase:
 *                     status: initialized
 *                   cloudinary:
 *                     status: configured
 *               meta: null
 *       503:
 *         description: API is running in a degraded state because one or more required dependencies are unavailable.
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       $ref: '#/components/schemas/HealthData'
 */
healthRouter.get('/', healthCheckHandler);

export default healthRouter;
