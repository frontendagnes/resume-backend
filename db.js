import fs from "fs/promises";
import mysql from "mysql2/promise";
import {
  createCVsTableSQL,
  createPersonalDataTableSQL,
  createSkillsTableSQL,
  createTableCVSkillsSQL,
  createTableCoursesSQL,
  createTableCoursesSkillsSQL,
  createTableEducationSQL,
  createTableEducationSkillsSQL,
  createTableExperienceSQL,
  createTableExperienceSkillsSQL,
  createTableImagesSQL,
  createUsersTableSQL,
  createTableUserPreferences,
  createTableLinksSQL,
  createTableLanguageSQL,
  createRefreshSessionsTableSQL,
} from "./sql/createTables.js";

export const CONFIG_FILE = "config.json";

let dbPool = null;

function getEnvConfig() {
  const host = process.env.DB_HOST;
  const user = process.env.DB_USER;
  const password = process.env.DB_PASSWORD ?? "";
  const database = process.env.DB_NAME;
  const port = process.env.DB_PORT ? Number(process.env.DB_PORT) : 3306;
  const ssl =
    process.env.DB_SSL === "true" ? { rejectUnauthorized: false } : undefined;

  if (host && user && database) {
    return { host, user, password, database, port, ssl };
  }

  return null;
}

async function loadFileConfig() {
  try {
    const data = await fs.readFile(CONFIG_FILE, "utf8");
    const parsed = JSON.parse(data);
    return {
      ...parsed,
      port: parsed.port ? Number(parsed.port) : 3306,
      ssl: parsed.ssl ?? undefined,
    };
  } catch (error) {
    if (error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

async function resolveConfig(explicitConfig = null) {
  if (explicitConfig) {
    return {
      ...explicitConfig,
      port: explicitConfig.port ? Number(explicitConfig.port) : 3306,
      ssl:
        explicitConfig.ssl ??
        (process.env.DB_SSL === "true"
          ? { rejectUnauthorized: false }
          : undefined),
    };
  }

  return getEnvConfig() || (await loadFileConfig());
}

export async function saveConfig(config) {
  await fs.writeFile(CONFIG_FILE, JSON.stringify(config, null, 2));
}

export async function isConfigured() {
  return (await resolveConfig()) !== null;
}

export async function initializeDbConnection(config = null) {
  if (dbPool) {
    await dbPool.end();
    dbPool = null;
  }

  const dbConfig = await resolveConfig(config);

  if (!dbConfig) {
    console.warn(
      "⚠️ Brak zmiennych środowiskowych DB_* oraz pliku konfiguracyjnego. Serwer w trybie konfiguracji.",
    );
    return;
  }

  try {
    dbPool = mysql.createPool({
      host: dbConfig.host,
      port: dbConfig.port,
      user: dbConfig.user,
      password: dbConfig.password,
      database: dbConfig.database,
      ...(dbConfig.ssl ? { ssl: dbConfig.ssl } : {}),
      waitForConnections: true,
      connectionLimit: 5,
      queueLimit: 0,
    });

    // Test połączenia zanim ruszy tworzenie tabel
    const conn = await dbPool.getConnection();
    conn.release();

    await initializeTable("users", createUsersTableSQL);
    await initializeTable("refresh_sessions", createRefreshSessionsTableSQL);
    await initializeTable("skills", createSkillsTableSQL);
    await initializeTable("images", createTableImagesSQL);
    await initializeTable("personal_data", createPersonalDataTableSQL);
    await initializeTable("cvs", createCVsTableSQL);
    await initializeTable("experience", createTableExperienceSQL);
    await initializeTable("education", createTableEducationSQL);
    await initializeTable("courses", createTableCoursesSQL);
    await initializeTable("cv_skills", createTableCVSkillsSQL);
    await initializeTable("experience_skills", createTableExperienceSkillsSQL);
    await initializeTable("education_skills", createTableEducationSkillsSQL);
    await initializeTable("courses_skills", createTableCoursesSkillsSQL);
    await initializeTable("user_preferences", createTableUserPreferences);
    await initializeTable("cv_links", createTableLinksSQL);
    await initializeTable("cv_languages", createTableLanguageSQL);

    console.log("✅ Połączenie z bazą danych ustanowione pomyślnie.");
  } catch (err) {
    console.error("❌ BŁĄD POŁĄCZENIA/INICJALIZACJI BAZY DANYCH:", err.message);
    if (dbPool) {
      await dbPool.end().catch(() => {});
      dbPool = null;
    }
    throw new Error(`Nie można połączyć się z bazą danych: ${err.message}`);
  }
}

export async function initializeTable(tableName, createTableSQL) {
  if (!dbPool) {
    throw new Error("Brak aktywnego połączenia z bazą danych.");
  }
  try {
    await dbPool.execute(createTableSQL);
    console.log(`✅ Tabela '${tableName}' jest gotowa.`);
  } catch (error) {
    console.error(`Błąd tworzenia tabeli ${tableName}:`, error);
    throw new Error(`Nie udało się utworzyć tabeli: ${tableName}`);
  }
}

export function getPool() {
  if (!dbPool) {
    throw new Error(
      "Brak aktywnego połączenia z bazą danych. Wymagana konfiguracja.",
    );
  }
  return dbPool;
}

export default {
  initializeDbConnection,
  saveConfig,
  isConfigured,
  initializeTable,
  getPool,
  CONFIG_FILE,
};
