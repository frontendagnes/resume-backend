import express from "express";

import { cleanupRefreshSessions } from "../controllers/maintenanceController.js";

const router = express.Router();

router.post("/cleanup-refresh-sessions", cleanupRefreshSessions);

export default router;
