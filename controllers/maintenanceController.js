import crypto from "crypto";

import { cleanupOldRefreshSessions } from "../services/refreshSessionService.js";

// ============================================================
// CZYSZCZENIE STARYCH SESJI REFRESH TOKEN
// ============================================================

export const cleanupRefreshSessions = async (req, res) => {
  const expectedSecret = process.env.CRON_SECRET;
  const receivedSecret = req.get("x-cron-secret");

  if (!expectedSecret) {
    console.error("Brak CRON_SECRET w zmiennych środowiskowych.");

    return res.status(503).json({
      message: "Usługa czyszczenia nie jest skonfigurowana.",
    });
  }

  if (!receivedSecret) {
    return res.status(401).json({
      message: "Brak autoryzacji.",
    });
  }

  const expectedBuffer = Buffer.from(expectedSecret);
  const receivedBuffer = Buffer.from(receivedSecret);

  if (
    expectedBuffer.length !== receivedBuffer.length ||
    !crypto.timingSafeEqual(expectedBuffer, receivedBuffer)
  ) {
    return res.status(401).json({
      message: "Brak autoryzacji.",
    });
  }

  try {
    const deletedRows = await cleanupOldRefreshSessions();

    console.log(`[CRON] Usunięto ${deletedRows} starych sesji refresh token.`);

    return res.status(200).json({
      message: "Czyszczenie sesji zakończone.",
      deletedRows,
    });
  } catch (error) {
    console.error("[CRON] Błąd czyszczenia sesji:", error);

    return res.status(500).json({
      message: "Nie udało się wyczyścić sesji.",
    });
  }
};
