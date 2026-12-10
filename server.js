import express from "express";
import cors from "cors";

import db from "./db.js";
import authRoutes from "./routes/auth.js";
import cvRoutes from "./routes/cvRoutes.js";
import imageRoutes from "./routes/imageRoutes.js";
import personalRoutes from "./routes/personalRoutes.js";
import preferencesRoute from "./routes/preferencesRoute.js";
import cronRoutes from "./routes/cron.js";

import cookieParser from "cookie-parser";
import fs from "fs/promises";
import * as dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.set("trust proxy", 1);

const allowedOrigins = [
  "http://localhost:3500",
  "http://localhost:4173",
  "https://www.resumecreator.xce.pl",
  "https://resumecreator.xce.pl",
];

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(new Error("Niedozwolone źródło CORS"));
    },
    methods: "GET,HEAD,PUT,PATCH,POST,DELETE",
    credentials: true,
  }),
);

app.use(cookieParser());
app.use("/uploads", express.static("uploads"));
app.use(express.json());

// ====================================================================
// ROUTY KONFIGURACJI
// ====================================================================

app.get("/api/status", async (req, res) => {
  try {
    const configured = await db.isConfigured();

    res.json({
      status: configured ? "READY" : "SETUP_REQUIRED",
      message: configured
        ? "Serwer jest połączony z bazą danych."
        : "Wymagana konfiguracja bazy danych. Proszę użyć endpointu /api/setup.",
    });
  } catch (error) {
    console.error("Błąd odczytu konfiguracji:", error);

    res.status(500).json({
      status: "ERROR",
      message: "Błąd serwera.",
    });
  }
});

app.post("/api/setup", async (req, res) => {
  const configData = req.body;

  if (
    !configData.host ||
    String(configData.host).trim() === "" ||
    !configData.user ||
    String(configData.user).trim() === "" ||
    !configData.database ||
    String(configData.database).trim() === ""
  ) {
    return res.status(400).json({
      message: "Wymagane pola: host, user, database.",
    });
  }

  try {
    await db.saveConfig(configData);

    console.log(`✅ Otrzymano konfigurację. Zapisano do ${db.CONFIG_FILE}.`);

    await db.initializeDbConnection(configData);

    res.status(200).json({
      status: "SUCCESS",
      message:
        "Konfiguracja zakończona pomyślnie. Serwer połączony z bazą danych.",
    });
  } catch (error) {
    await fs.unlink(db.CONFIG_FILE).catch(() => {});

    console.error("❌ Błąd konfiguracji/połączenia:", error.message);

    res.status(500).json({
      status: "ERROR",
      message: `Błąd podczas łączenia z bazą: ${error.message}`,
    });
  }
});

// ====================================================================
// GŁÓWNA FUNKCJA STARTUJĄCA SERWER
// ====================================================================

async function startServer() {
  await db.initializeDbConnection().catch(() => {
    console.log(
      "Serwer uruchomiony w trybie oczekiwania na konfigurację bazy danych.",
    );
  });

  // Logowanie i rejestracja
  app.use("/api/auth", authRoutes);

  // CV
  app.use("/api", cvRoutes);

  // Zdjęcia
  app.use("/api/images", imageRoutes);

  // Preferencje
  app.use("/api/preferences", preferencesRoute);

  // Dane personalne
  app.use("/api/personal", personalRoutes);

  // Zadania CRON
  app.use("/api/cron", cronRoutes);

  app.listen(PORT, () => {
    console.log(`🌐 Serwer Express.js działa na porcie ${PORT}`);
  });
}

// Uruchomienie serwera
startServer();
